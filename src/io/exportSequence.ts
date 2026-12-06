// SAVE-01/02/04 — export a sequenceData to GenBank / FASTA / plaintext.
//
// Split in two layers so the CONTENT (SAVE-01/02) is unit-testable headless:
//   · Pure builders (filenameFor / plaintextOf / fastaTextOf / genbankTextOf) —
//     sequenceData in, string out, no DOM/download side-effects.
//   · Side-effecting exporters (exportGenbank / exportFasta / exportPlaintext) —
//     each wraps a builder's string in a fresh Blob and hands it to file-saver's
//     saveAs, which triggers a NEW browser download to the user's default folder.
//
// SAVE-04 holds BY CONSTRUCTION: the only output sink is saveAs. There is no
// code path that accepts or writes back to a source File handle, so an export
// can never overwrite the file the user opened — it is always a fresh download.
//
// GenBank uses OVE's own jsonToGenbank serializer (M0-characterized: notes clean
// on this fixture; the /ApEinfo_fwdcolor->notes nuance is deferred to M2 and is
// NOT worked around here).

import { jsonToFasta, jsonToGenbank } from '@teselagen/bio-parsers'
import { applyOriginalLocations, flippedLocation, PRAGMA_BUCKETS } from './preserveLocations'
import { rewrapQualifiers } from './rewrapQualifiers'
import { reconcileDirection } from './reconcileDirection'
import {
  annotationsOf,
  movedLocation,
  movedPositionsOf,
  recordAtOpen,
  saveKeepingSource,
  sequenceOfOrigin,
  sourceSlotsOf,
  splitGenbank,
  type MovedPosition,
  type PreserveInput,
  type SourceFingerprints,
  type SourceSlot,
} from './preserveSourceText'
import { asOveArray } from '../ove/collections'
import { withTrailingGenbankRecords } from './genbankRecords'
import { doubleQuotesForExport } from './genbankQualifierQuotes'

export interface ExportableSequence {
  name?: string
  sequence?: string
  [key: string]: unknown
}

// --- Pure builders ----------------------------------------------------------

export function filenameFor(sequenceData: ExportableSequence, ext: string): string {
  const name = sequenceData?.name?.trim() || 'Untitled_Sequence'
  return `${name}.${ext}`
}

// SAVE-02: plaintext export is the raw bases string, verbatim — no header, no
// line wrapping.
export function plaintextOf(sequenceData: ExportableSequence): string {
  return sequenceData?.sequence ?? ''
}

// SAVE-01: FASTA via OVE's own serializer.
export function fastaTextOf(sequenceData: ExportableSequence): string {
  return jsonToFasta(sequenceData, {})
}

// Normalize an OVE id-keyed collection ({id: item}) OR a plain array to an array.
const asArray = asOveArray

// SeqBuilder parity (2026-07-15): `jsonToGenbank` writes the ENTIRE `primers` bucket as
// `primer_bind`, flattening PCR_primer (and any other primer sub-type). SeqBuilder — the
// export we match, oracle `src/fixtures/pDC128.seqbuilder.gbk` — keeps each type
// (pDC128: 20 PCR_primer + 7 primer_bind), and so does our `.sbd` reader (both read the
// same binary). bio-parsers preserves a feature's type verbatim when it sits in
// `features`, so for export we move primer-bucket items whose type is NOT exactly
// 'primer_bind' into `features`; true primer_bind stays in `primers`. This transforms
// only the export copy — the live editor and its primer-track display are untouched.
function preservePrimerTypesForExport(sd: ExportableSequence): ExportableSequence {
  const primers = asArray<{ type?: string }>(sd.primers)
  const toFeatures = primers.filter((p) => (p.type ?? '').toLowerCase() !== 'primer_bind')
  if (toFeatures.length === 0) return sd
  return {
    ...sd,
    features: [...asArray(sd.features), ...toFeatures],
    primers: primers.filter((p) => (p.type ?? '').toLowerCase() === 'primer_bind'),
  }
}

/**
 * GenBank fidelity S3 — force every qualifier value to a STRING before serializing.
 *
 * `jsonToGenbank` serializes each note value by calling string methods on it. `genbankToJson`
 * hands back `codon_start: [1]` as a NUMBER, so that call throws — and the try/catch in the
 * serializer wraps the WHOLE note loop, so ONE numeric qualifier discards EVERY qualifier on that
 * feature ("Warning: Note cannot be processed"). Every CDS carries /codon_start, which is why the
 * audit found whole annotation sets missing from re-saved files.
 *
 * Measured on NC_001284.gb (pristine NCBI, 117 CDS), file -> today -> with this coercion:
 *   db_xref 399 -> 156 -> 399 · product 141 -> 24 -> 141 · codon_start 117 -> 0 -> 117
 *   protein_id 117 -> 0 -> 117 · translation 117 -> 0 -> 117 · number 48 -> 0 -> 48
 *
 * Done here rather than by patching bio-parsers: a patched bundle is silently lost by `git pull`
 * (only `npm install` re-applies patches), and this is a property of the DATA we hand over.
 */
export function stringifyNoteValues(sd: ExportableSequence): ExportableSequence {
  const fix = <T,>(items: T): T => {
    for (const f of asArray<{ notes?: Record<string, unknown> }>(items as never)) {
      if (!f?.notes) continue
      for (const key of Object.keys(f.notes)) {
        const v = f.notes[key]
        const list = Array.isArray(v) ? v : [v]
        f.notes[key] = list.map((x) => (x === null || x === undefined ? '' : String(x)))
      }
    }
    return items
  }
  // The copy is deep enough to own every `notes` object we rewrite — the live editor state must
  // not be mutated by an export (it would turn 1 into "1" in the open document).
  const copy: ExportableSequence = {
    ...sd,
    features: asArray<Record<string, unknown>>(sd.features).map((f) => ({ ...f, notes: f.notes ? { ...(f.notes as object) } : undefined })),
    primers: asArray<Record<string, unknown>>(sd.primers).map((p) => ({ ...p, notes: p.notes ? { ...(p.notes as object) } : undefined })),
    parts: asArray<Record<string, unknown>>(sd.parts).map((p) => ({ ...p, notes: p.notes ? { ...(p.notes as object) } : undefined })),
  } as ExportableSequence
  fix(copy.features)
  fix(copy.primers)
  fix(copy.parts)
  return copy
}

// GenBank via OVE's own serializer (returns string at runtime; the .d.ts widens
// it to string | false). Primer sub-types preserved for SeqBuilder parity.
/**
 * GenBank text for a document — keeping the source file byte-for-byte wherever the user changed
 * nothing (`preserveSourceText.ts`), and re-serialising only what has to be.
 *
 * `genbankTextOfRebuilt` below is the pure rebuild-from-object path. It is still the fallback and
 * still what the round-trip tests exercise directly, but it can never reproduce a file it did not
 * write: measured over 188 real files, open+save with NO change produced 0 identical results.
 */
export function genbankTextOf(sequenceData: ExportableSequence): string {
  // A file with several records: the opened one is rebuilt or kept as below, the others are written
  // back behind it exactly as the file had them (io/genbankRecords.ts).
  return withTrailingGenbankRecords(firstRecordTextOf(sequenceData), (sequenceData as { originalTrailingRecords?: string }).originalTrailingRecords)
}

function firstRecordTextOf(sequenceData: ExportableSequence): string {
  const source = (sequenceData as { originalText?: string }).originalText
  const fingerprints = (sequenceData as { originalFingerprints?: SourceFingerprints }).originalFingerprints
  if (!source || !fingerprints) return genbankTextOfRebuilt(sequenceData)
  // Where the bases of the file stand now, when the bases were edited (an annotation pushed along by the edit is still the one it was).
  const parts = splitGenbank(source)
  const moved = parts ? movedPositionsOf(sequenceOfOrigin(parts.tail), String(sequenceData.sequence ?? '')) : undefined
  // Which source annotation each current one is, decided ONCE on the whole document: a text that
  // holds one annotation lifted out of it cannot tell (see rememberedLocationsFor).
  const slots = sourceSlotsOf(sequenceData, fingerprints, moved)
  return saveKeepingSource({
    source,
    current: sequenceData as PreserveInput['current'],
    sourceFingerprints: fingerprints,
    reserialise: (only) => genbankTextOfRebuilt(only ? withOnly(sequenceData, only) : sequenceData, slots, moved),
  }).text
}

/** The document with only the given annotations left in their buckets (the same objects; arrays stay arrays, keyed collections stay keyed). */
function withOnly(sequenceData: ExportableSequence, only: ReadonlySet<object>): ExportableSequence {
  const keep = (coll: unknown): unknown => {
    if (Array.isArray(coll)) return coll.filter((f) => f && only.has(f as object))
    if (coll && typeof coll === 'object') return Object.fromEntries(Object.entries(coll as Record<string, unknown>).filter(([, f]) => f && only.has(f as object)))
    return coll
  }
  const sd = sequenceData as unknown as Record<string, unknown>
  const out: Record<string, unknown> = { ...sd, features: keep(sd.features), primers: keep(sd.primers) }
  // Parts and the other pragma buckets are written too (whole-app review 22.11.2026: left whole here,
  // every Part of the document came out with each lifted block).
  for (const { bucket } of PRAGMA_BUCKETS) if (sd[bucket] !== undefined) out[bucket] = keep(sd[bucket])
  return out as unknown as ExportableSequence
}

/**
 * The remembered location string of every annotation `serialised` holds: per key, in the order the
 * writer emits the blocks of that key, undefined where nothing may be pasted back.
 *
 * Whole-app review 22.11.2026. The strings of a key used to be handed out in the order of whatever
 * blocks one serialisation held. A text holding ONE feature lifted out of the document, or a
 * document that lost the first feature of a key, then gave a feature the string of another (the `<`
 * of pAGT10983.gb moved to its neighbour). The string now follows the annotation: `slots` says which
 * source annotation it is. An annotation whose spans the user edited gets none, and one the user
 * flipped gets its string on the strand it has now (both were written back as the file had them,
 * because neither changes the first and last number).
 */
function rememberedLocationsFor(
  serialised: ExportableSequence,
  slots: Map<object, SourceSlot>,
  originalLocations: Record<string, string[]> | undefined,
  moved: MovedPosition | undefined,
): Record<string, (string | undefined)[]> | undefined {
  if (!originalLocations) return undefined
  const out: Record<string, (string | undefined)[]> = {}
  for (const { feature, key } of annotationsOf(serialised)) {
    if (!key) continue
    const slot = slots.get(feature)
    const stated = slot?.sameSpan ? originalLocations[slot.key]?.[slot.slot] : undefined
    // pushed along by a base edit in front of it (whole-app review level C, c1-10): the string moves with the annotation
    const remembered = stated && slot?.moved ? (moved ? movedLocation(stated, moved) : undefined) : stated
    ;(out[key] ??= []).push(remembered && slot?.flipped ? flippedLocation(remembered, (feature as { strand?: number }).strand === -1) : remembered)
  }
  return out
}

/** A top-level line a GenBank file states between its feature table and ORIGIN, never above FEATURES. */
const BASE_COUNT = /^BASE COUNT\b/

/**
 * The header lines the writer is given (`extraLines`), without the ones that stood BEHIND the feature table in the source, and those lines
 * apart (whole-app review level C, c1-02). The writer puts every line the parser did not model above FEATURES, so a rebuilt file with
 * `BASE COUNT` had it in the head, and Biopython refused the file ("Sequence line mal-formed"). BASE COUNT states the counts of the bases
 * the file had; after a base edit they are wrong, so it is not written at all (the source-preserving save, bases unchanged, keeps it where
 * it was). Any other line from behind the table goes back there, in front of ORIGIN.
 */
function linesBehindTheFeatureTable(sequenceData: ExportableSequence): { head: string[] | undefined; behind: string[] } {
  const extra = (sequenceData as { extraLines?: unknown }).extraLines
  if (!Array.isArray(extra)) return { head: undefined, behind: [] }
  const source = (sequenceData as { originalText?: string }).originalText
  const mid = source ? splitGenbank(source)?.mid ?? '' : ''
  const stated = new Set(mid.split(/\r\n|\r|\n/).map((l) => l.trimEnd()).filter(Boolean))
  const head: string[] = []
  const behind: string[] = []
  for (const line of extra as unknown[]) {
    const text = String(line)
    if (BASE_COUNT.test(text)) continue
    if (stated.has(text.trimEnd())) behind.push(text)
    else head.push(text)
  }
  return { head, behind }
}

/** What the parser reads a primer's bases from: the first note containing this (bio-parsers validateSequence). */
const SEQUENCE_IN_NOTE = /sequence:[ \r\n.]*[a-zA-Z]*/i

/**
 * A primer's bases are stated by ONE note (in place, on the export copy).
 *
 * Whole-app review 22.11.2026. The writer adds `/note="sequence: <bases>"` to every primer_bind that
 * has `bases`. A file that states them itself (SnapGene: `/note="color: black; sequence: ATGG..."`)
 * has that note back on the annotation (restoreDroppedQualifiers), so the block came out with both,
 * and with one more on every reopen and rewrite. Where a note already states the bases, it is made
 * to state the ones the primer has now, and the writer is given none to add.
 */
function statedBasesOnce(prepared: ExportableSequence): void {
  type Primer = { type?: string; bases?: string; notes?: Record<string, unknown> }
  // The writer's own test: everything in `primers`, and a feature typed primer_bind (or primer).
  const primers = [...asArray<Primer>(prepared.primers), ...asArray<Primer>(prepared.features).filter((f) => f?.type === 'primer_bind' || f?.type === 'primer')]
  for (const p of primers) {
    const notes = p?.notes?.note
    if (!p?.bases || !Array.isArray(notes)) continue
    const at = notes.findIndex((n) => typeof n === 'string' && SEQUENCE_IN_NOTE.test(n))
    if (at < 0) continue
    const note = notes[at] as string
    const stated = SEQUENCE_IN_NOTE.exec(note)![0].replace(/\s/g, '').slice('sequence:'.length)
    if (stated.toLowerCase() !== p.bases.toLowerCase()) p.notes!.note = notes.map((n, i) => (i === at ? note.replace(SEQUENCE_IN_NOTE, `sequence: ${p.bases}`) : n))
    delete p.bases
  }
}

/**
 * The document rebuilt from the parsed object. `slots` is given by the source-preserving save, which
 * asks for a part of the document and knows the whole; alone, the document is the whole.
 */
export function genbankTextOfRebuilt(sequenceData: ExportableSequence, slots?: Map<object, SourceSlot>, moved?: MovedPosition): string {
  // doNotMangleOrStripUrls: without it jsonToGenbank DELETES every URL from a note value
  // (mangleOrStripUrls' default branch replaces the match with ''). 10 occurrences in the corpus.
  const prepared = stringifyNoteValues(preservePrimerTypesForExport(sequenceData))
  const fingerprints = (sequenceData as { originalFingerprints?: SourceFingerprints }).originalFingerprints
  // A description changed under Properties > General is the DEFINITION (whole-app review level C, c1-01): the writer prefers `definition`,
  // which the parser filled from the file and nothing updates. On the export copy only.
  const opened = recordAtOpen(fingerprints)
  const description = typeof prepared.description === 'string' ? prepared.description : ''
  if (opened && description !== opened.description) (prepared as { definition?: string }).definition = description
  const { head: headLines, behind } = linesBehindTheFeatureTable(sequenceData)
  if (headLines) (prepared as { extraLines?: string[] }).extraLines = headLines
  // #88: a direction the user CHANGED must not be contradicted by the one the file used to state.
  // Runs on the export copy (stringifyNoteValues owns fresh `notes` objects), never on the store.
  reconcileDirection(asOveArray<{ arrowheadType?: unknown; notes?: Record<string, unknown> }>(prepared.features))
  // A double quote inside a value or a name is written doubled, as GenBank requires; undoubled, the
  // reader cut the value at it. On the export copy only (stringifyNoteValues made it).
  for (const bucket of [prepared.features, prepared.primers, (prepared as { parts?: unknown }).parts]) doubleQuotesForExport(asOveArray<{ name?: unknown; notes?: Record<string, unknown> }>(bucket))
  statedBasesOnce(prepared)
  const written = jsonToGenbank(prepared, {
    doNotMangleOrStripUrls: true,
  }) as string
  // the lines that stood between the feature table and ORIGIN go back there (linesBehindTheFeatureTable)
  const text = behind.length ? written.replace(/^ORIGIN/m, () => `${behind.join('\n')}\nORIGIN`) : written
  // S2: put back the location syntax the parser could not model (join / order / <, > / 55^56).
  // Only for features whose coordinates are still exactly what the file stated, or where a base edit pushed them — see preserveLocations.
  const withLocations = applyOriginalLocations(
    text,
    rememberedLocationsFor(
      sequenceData,
      slots ?? sourceSlotsOf(sequenceData, fingerprints),
      (sequenceData as { originalLocations?: Record<string, string[]> }).originalLocations,
      slots ? moved : undefined,
    ),
  )
  // S5 last: re-wrap qualifier values at SPACES. jsonToGenbank breaks them mid-word, and reading
  // rejoins wrapped values with a space — together that rotted our own files on the second save.
  return rewrapQualifiers(withLocations)
}

// The exportGenbank / exportFasta / exportPlaintext wrappers that used to live here were
// pre-standalone leftovers: browser blob-downloads from the era before the Electron shell, with
// no caller left. They were a SECOND, untested export path next to saveGenbank.ts, and
// save-round-trip correctness is the release gate — one path to it is the point.
// Removed 2026-07-25; the text builders above (genbankTextOf / fastaTextOf / plaintextOf) are
// what saveGenbank.ts and the round-trip tests use.
