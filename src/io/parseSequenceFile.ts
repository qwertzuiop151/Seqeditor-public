// Parse a File → OVE sequenceData WITHOUT touching any editor: the single decode path for every
// caller that needs a construct's bases (the Open button and drag-drop via openFile, the library
// indexer, the digest comparator's "add from folder").
//
// `.sbd` (SeqBuilder binary) is the one format bio-parsers can't read — decode it client-side via
// parseSbdBinary; FASTQ goes through our own reader (io/fastq.ts), and so does SnapGene .dna
// (io/snapgeneDna.ts: the bio-parsers reader dropped every qualifier and the primers). Everything else
// (FASTA / GenBank / .txt) goes through anyToJson.
// Colours are stamped by applyAppearanceScheme so all three views agree. A file that
// yields no usable sequence THROWS — never a silent bare sequence.
//
// Deliberately separate from openFile.ts, which imports the OVE store: this module stays free of
// that graph (and of `ove.css`, which the node test environment cannot parse) so the parse path is
// directly testable.

import { anyToJson, validateSequenceArray } from '@teselagen/bio-parsers'
import { openSbd } from './openSbd'
import { isFastqFileName, parseFastq } from './fastq'
import { parseSnapgeneDna } from './snapgeneDna'
import { applyAppearanceScheme } from '../editor/appearance'
import { AMBIGUOUS_TEXT_EXTENSIONS, correctedFileName, fileExtension } from './sniffSequenceFormat'
import { isSequenceFile, isSupportedFile, notASequenceFileMessage, unsupportedFileMessage } from './fileTypes'
import { normalizeGenbankText } from './normalizeGenbankText'
import { splitFirstGenbankRecord } from './genbankRecords'
import { shieldQualifierValues, unshieldAnnotations } from './genbankQualifierQuotes'
import { restoreGeneQualifier, type FeatureLike } from './restoreGeneQualifier'
import { restoreDroppedQualifiers, qualifiersInText, keyOfFeature, type QualifierBearer } from './restoreDroppedQualifiers'
import { applyDnasTitleNames, applyStandardNames, type NamableAnnotation } from './dnasTitleName'
import { collectOriginalLocations, PRAGMA_BUCKETS } from './preserveLocations'
import { fingerprintsOf, type SourceFingerprints } from './preserveSourceText'
import { asOveArray } from '../ove/collections'
import { openedAsCircular } from './openTopology'
import { formatBp } from '../util/formatNumber'

/** Extensions that are GenBank TEXT, so the caret repair can run on them before parsing. */
const GENBANK_EXTENSIONS: ReadonlySet<string> = new Set(['gb', 'gbk', 'gbff', 'genbank', 'ape'])

/** Parsed OVE sequenceData (the fields tools read off it: sequence + circular + name). */
export type ParsedSequence = { sequence?: string; circular?: boolean; name?: string }

// Refuse to parse absurdly large files. Nothing this tool works on comes close: a plasmid is
// kilobytes, a whole bacterial genome in GenBank is ~10 MB. The reason for the guard is the
// LIBRARY INDEXER, which walks a folder unattended and parses everything it finds — one stray
// multi-gigabyte file (a sequencing run dumped into the constructs share) would otherwise hang
// the scan with no indication of which file did it. Named so the message can say WHY.
export const MAX_SEQUENCE_FILE_BYTES = 64 * 1024 * 1024

/** Human-readable megabytes for the size message ("64 MB"), independent of machine locale. */
function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

export interface ParseOptions {
  /**
   * The topology the text states is kept (io/openTopology.ts). For a document a module of THIS app wrote
   * a moment ago (a cloning product, a generated sequence, a read opened as a sequence): there the
   * statement is the app's own and not metadata of unknown reliability.
   */
  statedTopology?: boolean
}

export async function parseSequenceFile(file: File, opts: ParseOptions = {}): Promise<ParsedSequence> {
  // issue #130: the format rule, asked again at the decode path. The Workspace already refuses an
  // unsupported file before a window exists; this is for every OTHER caller (the library indexer,
  // the digest comparator's folder add), which would otherwise hand bio-parsers bytes it reads as
  // a bare sequence and never rejects — a JPEG came back as seven rows of "bases".
  if (!isSupportedFile(file.name)) throw new Error(unsupportedFileMessage(file.name))
  // The app opens more than sequences (a design, a saved alignment, into their own windows); this path reads sequences only.
  if (!isSequenceFile(file.name)) throw new Error(notASequenceFileMessage(file.name))
  if (file.size > MAX_SEQUENCE_FILE_BYTES)
    throw new Error(`The file is ${mb(file.size)}; the limit is ${mb(MAX_SEQUENCE_FILE_BYTES)}.`)
  if (file.name.toLowerCase().endsWith('.sbd')) {
    const sequenceData = await openSbd(file)
    applyAppearanceScheme(sequenceData)
    return sequenceData
  }
  if (isFastqFileName(file.name)) return fastqSequence(file)
  // #73: bio-parsers picks its parser from the EXTENSION alone, and `.seq` is hard-mapped to JBEI
  // XML — but NCBI hands out GenBank text under that name. Sniff the content of the ambiguous
  // extensions and pass a filename whose extension matches the bytes.
  let results
  // The GenBank text we handed the parser, kept so the qualifier restore below can read what the
  // file actually stated. Null for anything that is not GenBank text (binary .dna, .ab1, FASTA).
  let genbankSource: string | null = null
  // The bytes exactly as the file had them, and whether the caret repair changed anything beyond
  // line endings. Both are needed by the source-preserving save (preserveSourceText.ts).
  let rawGenbankText: string | null = null
  let repairChangedContent = false
  // The records of a multi-record GenBank file behind the first one, exactly as the file has them
  // (io/genbankRecords.ts). The first record is the construct; these are kept beside it and written
  // back on save, where they used to be deleted.
  let trailingRecords = ''
  // normalizeGenbankText does two different things and only one of them disqualifies the raw text.
  // Rejoining wrapped qualifier values runs on EVERY file and is a reading aid — the raw text is
  // still the good one, and keeping it is the whole point. Repairing the DNASTAR caret dialect is
  // different: there the raw text is the broken shape the parser could not read, so a block taken
  // from it would carry that damage straight back out.
  const isCaretRepair = (repair: string) => !repair.startsWith('rejoined wrapped qualifier values')
  if (AMBIGUOUS_TEXT_EXTENSIONS.has(fileExtension(file.name))) {
    const whole = await file.text()
    const { first: text, rest } = splitFirstGenbankRecord(whole)
    trailingRecords = rest
    const corrected = correctedFileName(file.name, text)
    // GenBank fidelity S1: repair the DNASTAR caret dialect BEFORE the parser sees it. It is a no-op
    // on every other file (the marker is a line of nothing but carets), and without it 7 of the 188
    // GenBank files on this machine either throw or silently come back as 0 bp.
    const repaired = normalizeGenbankText(text)
    // Quotes and backslashes inside qualifier values are shielded from the parser, which cuts a
    // value at its first inner quote (io/genbankQualifierQuotes.ts); they come back further down.
    genbankSource = shieldQualifierValues(repaired.text)
    rawGenbankText = text
    repairChangedContent = repaired.repairs.some(isCaretRepair)
    results = corrected
      ? await anyToJson(genbankSource, { acceptParts: true, fileName: corrected })
      : await anyToJson(genbankSource, { acceptParts: true, fileName: file.name })
  } else {
    // Non-ambiguous extensions still reach the same repair, but only when they are text: a binary
    // (.ab1) must go to anyToJson as a File.
    if (GENBANK_EXTENSIONS.has(fileExtension(file.name))) {
      const whole = await file.text()
      const { first: text, rest } = splitFirstGenbankRecord(whole)
      trailingRecords = rest
      const repaired = normalizeGenbankText(text)
      genbankSource = shieldQualifierValues(repaired.text)
      rawGenbankText = text
      repairChangedContent = repaired.repairs.some(isCaretRepair)
      results = await anyToJson(genbankSource, { acceptParts: true, fileName: file.name })
    } else if (fileExtension(file.name) === 'dna') {
      // SnapGene: our own reader of the packets (io/snapgeneDna.ts), which keeps what the bio-parsers reader dropped: every qualifier, the primers, and a gap segment as no location.
      results = await snapgeneResults(file)
    } else {
      results = await anyToJson(file, { acceptParts: true })
    }
  }
  const first = Array.isArray(results) ? results[0] : undefined
  // A record without bases (an NCBI CON record, a feature table only) parses with success and an empty sequence; it opened as a
  // 0 bp window with every feature moved to position 1 and was indexed as a construct (whole-app review, packet 3). The header's
  // contract: a file that yields no usable sequence THROWS, in the words the FASTQ branch below uses.
  if (first?.success && first.parsedSequence && !String((first.parsedSequence as ParsedSequence).sequence ?? '')) throw new Error('The file contains no sequence.')
  if (first?.success && first.parsedSequence) {
    // S3b: genbankToJson consumes /gene as the feature NAME and drops the qualifier, so a re-saved
    // file says /label where the original said /gene. Put it back from the text — never invented,
    // only restored where the file states it (14 793 occurrences across the corpus here).
    if (genbankSource) {
      const sd = first.parsedSequence as { features?: unknown; primers?: unknown; originalLocations?: Record<string, string[]>; originalTrailingRecords?: string }
      if (trailingRecords) sd.originalTrailingRecords = trailingRecords
      const feats = [...asOveArray<FeatureLike>(sd.features), ...asOveArray<FeatureLike>(sd.primers)]
      // General first: everything the text states and the parser dropped (/direction and anything a
      // future parser version absorbs). /gene then fills the gap it cannot reach — a feature whose
      // location the general key could not match still gets its gene back from its NAME.
      restoreDroppedQualifiers(genbankSource, feats)
      restoreGeneQualifier(genbankSource, feats)
      // issue #132: DNASTAR writes the feature NAME in `/dnas_title`, which bio-parsers does not
      // know — those annotations arrive as "Untitled Feature". Runs after the two restores above,
      // because it reads the qualifiers they put back, and BEFORE the fingerprints below, so a name
      // taken from the file is part of the unchanged baseline and saving still keeps every byte.
      // issues #176/#177: Geneious states the NAME in `/standard_name`, also unknown to the parser.
      // It goes first because it outranks the note/product fallbacks, and `/label` is asked of the
      // text, since the parser consumes it.
      const stated = qualifiersInText(genbankSource)
      applyStandardNames(feats as NamableAnnotation[], (a) => {
        const key = keyOfFeature(a as QualifierBearer)
        return key !== null && (stated.get(key)?.label?.length ?? 0) > 0
      })
      applyDnasTitleNames(feats as NamableAnnotation[])
      // The real quotes and backslashes go back into names and qualifier values, after every step
      // that reads them from the shielded text and before the fingerprints below are taken.
      unshieldAnnotations(feats)
      // Parts (and the other pragma buckets) are annotations of the file too: they are saved through
      // the same block matching since the whole-app review 22.11.2026, so their names are the real ones.
      for (const { bucket } of PRAGMA_BUCKETS) unshieldAnnotations(asOveArray((sd as Record<string, unknown>)[bucket]))
      // S2: remember the location syntax the parser cannot model, to paste back on export. Kept
      // BESIDE the features, not on them — a private qualifier would show up in the notes panel.
      const locations = collectOriginalLocations(genbankSource)
      if (Object.keys(locations).length) sd.originalLocations = locations
      // The whole source text plus a fingerprint per feature, so saving can keep every byte the
      // user did not change (preserveSourceText.ts). Re-serialising is what made 0 of 188 files
      // come back identical. The fingerprints are taken HERE, before the user can edit anything —
      // they are the baseline "unchanged" is measured against, and re-deriving them at save time
      // would compare the document with itself.
      // The RAW file text, not the repaired one: normalizeGenbankText rewrites every line ending to
      // LF, and keeping its output made the saved file differ from the source in exactly that way —
      // 24 of the first 25 files, for no other reason. Where the repair changed more than the line
      // endings the raw text is NOT kept, because its content is the broken dialect the parser
      // could not read and a block taken from it would carry that damage back out.
      // The fingerprints are kept for every GenBank file, also where the raw text is not (whole-app
      // review 22.11.2026): the remembered locations above are handed back per annotation by them
      // (which one it was, whether it was flipped or its spans edited), on the full rebuild too.
      ;(sd as { originalFingerprints?: SourceFingerprints }).originalFingerprints = fingerprintsOf(sd)
      if (rawGenbankText !== null && repairChangedContent === false) (sd as { originalText?: string }).originalText = rawGenbankText
    }
    applyAppearanceScheme(first.parsedSequence)
    // issues #199/#200: the file's own circular/linear statement is not believed (io/openTopology.ts).
    if (!opts.statedTopology) openedAsCircular(first.parsedSequence)
    const moved = movedAnnotationNames(first.messages)
    if (moved.length) MOVED_ON_OPEN.set(first.parsedSequence, moved)
    return first.parsedSequence
  }
  throw new Error(first?.messages?.join(' ') || 'Could not open file.')
}

// A SnapGene .dna file as the result list anyToJson gives, so that everything below the parser treats it as before (the tidy-up of bio-parsers, the colours, the topology rule). A file that
// is no SnapGene file, or ends inside a packet, is a failed result with the sentence of the reader, which the caller throws.
async function snapgeneResults(file: File) {
  let dna
  try {
    dna = parseSnapgeneDna(new Uint8Array(await file.arrayBuffer()))
  } catch (e) {
    return [{ success: false, messages: [e instanceof Error ? e.message : String(e)] }]
  }
  const { name, ...rest } = dna
  const stem = file.name.replace(/\.[^./\\]*$/, '')
  // The tidy-up of bio-parsers reads the notes of a feature as GenBank text: it removes /label, else /gene, else /name (they stood for the feature's name), moves "sequence:" notes into the bases and
  // reads pragmas. The qualifiers of a .dna file are none of that, so the features go through it WITHOUT notes, marked by a number, and the notes of the file are put back on the features that
  // come out (primers carry none).
  const marked = dna.features.map((f, i) => ({ ...f, notes: {}, id: `snapgene-feature-${i}` }))
  const results = validateSequenceArray(
    [{ success: true, messages: [], parsedSequence: { ...rest, features: marked, name: name ?? stem, description: dna.description ?? '', size: dna.sequence.length } }],
    { acceptParts: true, isProtein: false },
  )
  const out = (results[0]?.parsedSequence ?? {}) as { features?: unknown }
  for (const f of asOveArray<{ id?: string; notes?: Record<string, string[]> }>(out.features)) {
    const at = /^snapgene-feature-(\d+)$/.exec(f.id ?? '')
    if (!at) continue
    f.notes = dna.features[Number(at[1])].notes
    delete f.id
  }
  return results
}

// FASTQ (11.11.2026) goes through OUR reader (io/fastq.ts; the reasons are measured there). Opened by
// the user, a FASTQ file is NOT read here at all: it opens as the reads window (reads/FastqReadsView.tsx,
// routed in Workspace.openFileAtRange), where a read is chosen. This branch serves the callers that
// want ONE sequence of a file without a window (the library index, the digest windows' folder
// search): the first record that has bases, as a plain linear sequence.
//
// NO `chromatogramData` (11.11.2026 on the first version, which drew the quality on the
// editor's chromatogram track, which looked bad). The quality of a read
// is shown in the reads window and nowhere else; a sequence made from a read carries bases only.
async function fastqSequence(file: File): Promise<ParsedSequence> {
  const records = parseFastq(await file.text())
  if (!records.length) throw new Error('The file contains no FASTQ record.')
  const first = records.find((r) => r.sequence.length > 0)
  if (!first) throw new Error('The file contains no sequence.')
  const [result] = validateSequenceArray(
    [{ success: true, messages: [], parsedSequence: { name: first.name, sequence: first.sequence, circular: false, description: '' } }],
    { acceptParts: true, isProtein: false },
  )
  const parsed = result?.parsedSequence as ParsedSequence | undefined
  if (!result?.success || !parsed?.sequence) throw new Error(result?.messages?.join(' ') || 'Could not open file.')
  applyAppearanceScheme(parsed)
  return parsed
}

// Audit finding F4 (2026-10-26): the parser's tidy-up (sequence-utils coerceLocation) MOVES an annotation whose start or end lies
// outside the sequence onto its first or last base, and says so in `messages`, which a successful open dropped. So a feature came up
// moved without a word. Measured (dev/gb-fidelity/clamped-coordinates-census.mjs): 2 of 181 GenBank files here, both RBS Calculator
// maps whose feature starts at 0. The names are kept BESIDE the parsed data (not on it, so nothing reaches the file on save) and
// openFile.ts, the interactive open, states them; the background readers (library index, folder search) stay quiet.
const MOVED_ON_OPEN = new WeakMap<object, string[]>()
const MOVED_MESSAGE = /^Invalid (?:feature|annotation|part|primer)?\s*(?:start|end):.*? detected for (.+?) and set to /i

/** Names of the annotations the parser moved into the sequence, from its messages (pure, exported for its test). */
export function movedAnnotationNames(messages: unknown): string[] {
  const out: string[] = []
  for (const m of Array.isArray(messages) ? messages : []) {
    const hit = MOVED_MESSAGE.exec(String(m))
    if (hit && !out.includes(hit[1])) out.push(hit[1])
  }
  return out
}

/** The annotations parseSequenceFile reported as moved for this parsed construct (empty if none). */
export function annotationsMovedOnOpen(parsed: object): string[] {
  return MOVED_ON_OPEN.get(parsed) ?? []
}

/** The notice for them; says what was tested: a coordinate outside the sequence, at either end. */
export function annotationsMovedMessage(names: string[], size: number): string {
  const shown = names.slice(0, 8).join(', ') + (names.length > 8 ? `, and ${names.length - 8} more` : '')
  return `${names.length} annotation${names.length === 1 ? '' : 's'} lay outside the ${formatBp(size)} sequence and ${names.length === 1 ? 'was' : 'were'} moved into it: ${shown}.`
}
