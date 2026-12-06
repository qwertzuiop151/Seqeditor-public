// DNASTAR SeqBuilder `.sbd` BINARY parser — TypeScript port of the former Python
// sbd_binary.py (removed with the backend 2026-07-25; see git history)
// (IMPORT-05). This removes the last Python-only dependency so the app can ship
// as a standalone Electron build with no backend (see docs/plans/
// SeqEditor_Electron-Standalone_Plan.md). Validated feature-by-feature against
// src/fixtures/pDC128.groundtruth.gb — see sbdBinary.test.ts.
//
// Format: the file is a container that states where everything is (`sbdContainer.ts`): the
// residues are the `UVSQ` section, each annotation is one `UVFT` section (a record), in the order
// of the file's own table. Nothing is found by scanning for a signature. Inside a record
// (`sbdRecordLayout.ts`):
//   * +6/+7   : u8 length + that many bytes = the annotation NAME (UTF-8 where SeqBuilder wrote a
//               non-ASCII letter).
//   * +267    : the feature TYPE (source / primer_bind / promoter / CDS / rep_origin / PCR_primer /
//               misc_feature / repeat_region / 5'UTR / 3'UTR / misc_structure ...).
//   * +350    : the number of SEGMENTS; one for an ordinary annotation, several for a join, none
//               for an annotation without a location.
//   * per segment: two BIG-ENDIAN uint32 coordinates, 1-based inclusive, and a DIRECTION field.
//               The pair is in display order (reverse = end, start), but the strand is read from
//               the direction field, which also holds for a one-base annotation. A second value
//               beyond the sequence length means the segment wraps the origin.
//   * the qualifiers follow the head as literal GenBank text (`/key=value` entries, CR-separated).
//     span; we pull descriptive /note (excluding SnapGene-only `color:` notes).
// PER-FEATURE COLOUR EXISTS IN THE FILE AND WE DO NOT READ IT (measured 2026-08-04).
// This comment used to say colour was "NOT recoverable per-feature from this binary (proven in
// 03-04)". That is wrong as a statement about the FORMAT: `src/fixtures/pDC128.groundtruth.gb`,
// written by SeqBuilder from this very .sbd, gives its `misc_feature` FOUR different colours, so
// the information is in the source and SeqBuilder reads it. What was proven is only that WE had not
// found it. Two hypotheses have since been excluded, both by measurement:
//   * the RGB triple is NOT stored near the record — over ±1200 bytes around each of 51 records,
//     no offset holds the right colour for more than 2 of them;
//   * the record carries NO field referencing a style — no byte, u16 or u32 in its first 700 bytes
//     groups the records by colour.
// So the link lives outside the record, in a parallel table. Until it is found the reader colours
// by TYPE (sbdColors.ts, STYLE+33/+37), which is right for every type that uses one colour and
// wrong for the rest. It still fabricates nothing — a type colour is
// stated by the file, just not the whole truth.
//
// This builds OVE-shaped sequenceData (0-based INCLUSIVE feature coords; an
// origin-spanning feature is start>end on a circular sequence — exactly what
// genbankToJson yields) and is fed DIRECTLY to updateEditor. We do NOT round-trip
// through jsonToGenbank/genbankToJson: that serializer wraps long /note text and
// rejoins it lossily (e.g. "and related" -> "andrelated"), corrupting notes.
// Feeding the parsed sequenceData straight in preserves notes byte-for-byte; OVE
// tidies it (ids/locations) on updateEditor. Primer-typed features are bucketed
// into `primers` here (the job genbankToJson used to do).
import { parseQualifierTail } from './sbdQualifiers'
import { inspectSbdContainer, sequenceResource, sectionBytes, PROTEIN_RESOURCE_TAG } from './sbdContainer'
import { readRecordLayout } from './sbdRecordLayout'

// A feature whose type marks it a primer routes into OVE's primers track.
function isPrimerType(type: string): boolean {
  return type.toLowerCase().includes('primer')
}

export interface SbdFeature {
  /**
   * WHICH RECORD IN THE FILE THIS ANNOTATION IS — `sbd:<byte offset of the record>`.
   *
   * Set here rather than left to OVE, which stamps a random `shortid` on any annotation that arrives
   * without one. That id is stable for the session and is what `sbdDiffOps` matches on, so with a
   * random one a saved `.sbd` could tell a rename from a delete-plus-add but could not say WHICH
   * record to rename. It carries the OFFSET, not the slot index: the parser reaches its records
   * through a filtered, de-duplicated view of the directory, so its position in that list is not
   * necessarily the directory's own entry index — while the offset identifies the entry exactly.
   * `sbdRecordOffset()` reads it back; `sbdApplyOps` turns it into a slot against the real directory.
   */
  id: string
  name: string
  type: string
  start: number // 0-based inclusive
  end: number // 0-based inclusive (may be < start for an origin-spanning feature)
  strand: 1 | -1
  forward: boolean
  /** Every segment of a JOIN, 0-based inclusive, in the file's order. Absent for one segment. */
  locations?: { start: number; end: number }[]
  notes?: Record<string, string[]>
  color?: string // `#rrggbb`; NOT set on open since 2026-09-27 (app palette wins, see openSbd.ts)
}

/** An annotation the file holds WITHOUT a location: a record with no segment. */
export interface SbdUnlocatedAnnotation {
  name: string
  type: string
}

export interface SbdSeqData {
  name: string
  circular: boolean
  sequence: string
  features: SbdFeature[]
  primers: SbdFeature[]
  /** Annotations without a location (8 in the corpus, one file). They cannot be placed on a map
   *  and are named here so that the caller can say so instead of dropping them. */
  unlocated?: SbdUnlocatedAnnotation[]
  /**
   * The GenBank header the file carries (`UVTX` section), when it carries one: the text from LOCUS
   * to the last COMMENT line, as the file SeqBuilder imported stated it (426 of 572 corpus files;
   * the others hold only the marker "^^"). DEFINITION, the references and the comments are in it.
   */
  headerText?: string
}

/** The id form that points an annotation at its `.sbd` record: `sbd:<record byte offset>`. */
export function sbdRecordId(recordOffset: number): string {
  return `sbd:${recordOffset}`
}

/**
 * The record offset an id points at, or null when the id did not come from a `.sbd`.
 *
 * Null is the answer for a feature the user ADDED after opening the file — it has an OVE-generated
 * id and no record behind it — so a caller can tell "not from this file" from "record 12345" instead
 * of guessing from a parse failure.
 */
export function sbdRecordOffset(id: unknown): number | null {
  if (typeof id !== 'string' || !id.startsWith('sbd:')) return null
  const n = Number(id.slice(4))
  return Number.isInteger(n) && n >= 0 ? n : null
}

/**
 * TOPOLOGY — the file states it, in a one-byte block that says what it is: `SBLinear`.
 *
 * Until 2026-08-04 this was not read at all. `circular` was a SIDE EFFECT: true only when some
 * feature happened to run past the end of the sequence. A circular plasmid whose annotations all
 * sit inside therefore came out LINEAR — 7 of 18 files measured against SnapGene. That is not
 * cosmetic: one cut in a circular molecule gives ONE fragment and in a linear one TWO, so every
 * digest prediction depended on a coincidence of annotation placement.
 *
 * How it was found, and why the name matters: a search for a byte at a fixed FILE offset found
 * nothing — no byte and no bit separates the two groups anywhere in the file, which is what a
 * format with variable-length nested blocks predicts. Walking the block grammar instead
 * (dev/sbd-re/sbd_blocks.py) surfaced `SBLinear len=1` among the first blocks of every file. Its
 * value then matched SnapGene's own reading on 21 of 21 labelled files, 0 = circular, 1 = linear,
 * and over the whole 520-file collection it takes ONLY those two values (387 zeros, 127 ones) in
 * 514 of them. A coincidence takes many values; a flag takes two. The block's NAME agrees with the
 * measurement independently, which is the part a correlation alone could not give.
 */
const TOPOLOGY_TAG = 'SBLinear'

/** The topology the file states, or null when it does not (6 of 520 files carry no such block). */
function readIsCircular(bytes: Uint8Array): boolean | null {
  const tag = TOPOLOGY_TAG
  for (let i = 0; i + 12 < bytes.length; i++) {
    if (bytes[i] !== tag.charCodeAt(0)) continue
    let matched = true
    for (let k = 1; k < tag.length; k++) {
      if (bytes[i + k] !== tag.charCodeAt(k)) { matched = false; break }
    }
    if (!matched) continue
    // The tag field is 8 bytes NUL-padded, then a u32 little-endian length. Only a length of
    // exactly 1 is the topology flag; anything else is a different block that starts the same way.
    if (bytes[i + 8] !== 1 || bytes[i + 9] || bytes[i + 10] || bytes[i + 11]) continue
    return bytes[i + 12] === 0
  }
  return null
}

// latin1 decode (each byte -> same code point) matching the Python `latin1` use.
function latin1(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return s
}

/**
 * XML/HTML character references stored AS TEXT, turned back into the characters they stand for
 * (issue #181). A program the construct passed through before SeqBuilder escaped characters the way
 * XML does, and SeqBuilder kept the escape as part of the text: a name read "seq ok&#x1E;&#x1F;"
 * (two invisible control characters, escaped), and 20 of 578 corpus files carry `&quot;` in their
 * notes ("&quot;B&quot; overhang from GreenGate", pJF1485), 48 values. Characters that decode to
 * control characters are dropped, since they are invisible and only ever were noise in a name.
 * Only the escapes are touched; a lone "&" stays an "&".
 */
const NAMED_ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }
// oxlint-disable-next-line no-control-regex -- removing control characters IS this function's job.
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g
export function decodeEntityText(s: string): string {
  if (!s.includes('&')) return s
  const out = s.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(quot|amp|lt|gt|apos));/g, (m, hex, dec, named) => {
    if (named) return NAMED_ENTITIES[named]
    const cp = hex ? parseInt(hex, 16) : parseInt(dec, 10)
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m
  })
  return out === s ? s : out.replace(CONTROL_CHARS, '').trim()
}

// The annotation's name: a u8 length at +6, then that many bytes. SeqBuilder writes a non-ASCII
// letter as UTF-8 ("Fünftel 1" in the corpus, 22 records), so the bytes are decoded the way a
// qualifier value is. A name used to be dropped as soon as one byte was outside printable ASCII.
const NAME_LEN_AT = 6
function readName(rec: Uint8Array): string {
  const ln = rec[NAME_LEN_AT]
  if (!ln) return ''
  const raw = rec.subarray(NAME_LEN_AT + 1, NAME_LEN_AT + 1 + ln)
  const text = decodeEntityText(decodeValue(latin1(raw)))
  // oxlint-disable-next-line no-control-regex -- removing control characters IS this line's job.
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim()
}

// The feature type: a u8 length at +266, then that many ASCII bytes.
const TYPE_LEN_AT = 266
function readType(rec: Uint8Array): string {
  const ln = Math.min(rec[TYPE_LEN_AT], 60)
  let out = ''
  for (let p = TYPE_LEN_AT + 1; p < TYPE_LEN_AT + 1 + ln; p++) {
    if (rec[p] < 32 || rec[p] >= 127) break
    out += String.fromCharCode(rec[p])
  }
  return out
}

// Pull ALL GenBank qualifiers from a record's byte span (/gene, /product,
// /codon_start, /label, /note, /translation, …) keyed by name, so the editor shows
// the full annotation — SeqBuilder stores them as literal GenBank text in the
// record and previously we surfaced only /note (everything else was dropped).
// SnapGene-style `color:` /note values are still excluded (import artifact).
//
// ONE GRAMMAR FOR READING AND WRITING (2026-09-27). This used to be a regex over the whole record
// span, `/key=("…"|[^\r\n\0/]*)`, and a BARE value stopped at its first "/": `/label=M13/pUC
// Forward` was read as "M13" — 544 values (317 labels, 227 notes) in 382 of 525 files, measured by
// `dev/sbd-re/qualifier-reader-phantom-gate.mjs (all-keys gate; the census that found it was folded in)`. The writer meanwhile used the qualifier grammar
// (`sbdQualifiers.parseQualifierTail`: entries separated by CR, quoted or bare per KEY), which
// re-emits all 18 914 real tails byte-identically. Two readers of one byte format is how they came
// to disagree, so the reader now uses the grammar too, on the record's TEXT only — the binary head
// is never scanned, which is also what removes the phantom risk the filters below were built for.
// DNASTAR-internal keys that are editor state, not biological annotation — SeqBuilder
// itself never shows them as qualifiers, and they are not valid GenBank qualifiers,
// so keep them out of the feature (display AND export). `current` = the active-
// feature 0/1 flag; `dnas_title` = SeqBuilder's internal auto-title.
const INTERNAL_QUALS = new Set(['current', 'dnas_title'])

// The allow-list below stays, now as a DISPLAY decision: pLannotate/SnapGene write keys such as
// /database, /identity, /match_length that are tool bookkeeping, not annotation.
// Historical (issue #10), when the reader still scanned the whole span: it scanned (decoded latin1), which includes
// undecoded binary (display coords, colours, internal codes). Arbitrary bytes can coincidentally
// spell a `/word=value` run and attach a PHANTOM qualifier from noise. Guard two ways:
//   (1) accept only real GenBank/INSDC feature qualifier keys (+ common tool keys) — an unknown
//       key like `/x9f=` is binary noise, dropped;
//   (2) reject a value containing control / non-printable bytes — real qualifier text is printable,
//       so a whitelisted key followed by a binary run is dropped too.
// The 51/51 pDC128 gate stays green: every real qualifier there (gene/product/codon_start/label/
// note/translation/standard_name/db_xref/function/…) is in this set.
const ACCEPTED_QUALS = new Set([
  // standard INSDC feature qualifiers (the biologically meaningful, printable ones)
  'allele', 'anticodon', 'bound_moiety', 'citation', 'clone', 'clone_lib', 'codon_start', 'compare',
  'db_xref', 'direction', 'EC_number', 'estimated_length', 'exception', 'experiment', 'frequency',
  'function', 'gap_type', 'gene', 'gene_synonym', 'inference', 'label', 'linkage_evidence', 'locus_tag',
  'map', 'mobile_element_type', 'mod_base', 'ncRNA_class', 'note', 'number', 'old_locus_tag', 'operon',
  'organism', 'partial', 'phenotype', 'product', 'protein_id', 'pseudo', 'pseudogene', 'recombination_class',
  'regulatory_class', 'replace', 'ribosomal_slippage', 'rpt_family', 'rpt_type', 'rpt_unit_range',
  'rpt_unit_seq', 'satellite', 'standard_name', 'tag_peptide', 'translation', 'transl_except',
  'transl_table', 'trans_splicing',
  // INSDC SOURCE-feature qualifiers. Added 2026-09-09 after a census of the whole `.sbd` collection
  // (dev/sbd-re/qualifier-quoting-census.mjs: 18 914 records, 39 distinct keys) showed `mol_type`
  // alone appearing 526 times and being DROPPED on read — every `source` feature in every file
  // carries one. It surfaced while checking what the new .sbd writer produces: the writer wrote it,
  // the reader threw it away, and from the outside that is indistinguishable from a writer bug.
  'mol_type', 'organelle', 'cultivar', 'tissue_type', 'strain', 'culture_collection', 'isolate',
  'codon_recognized',
  // The rest of the INSDC qualifier list (Feature Table Definition, Appendix III). Added 06.12.2026 (review level C, c2-04): Save as .sbd writes
  // every qualifier of a GenBank construct, and /plasmid, /host, /country or /artificial_location were gone when the file was opened again. None of
  // these keys occurs in the 18 915 records of the 572 corpus files, so no file opened before shows anything new.
  'altitude', 'artificial_location', 'bio_material', 'cell_line', 'cell_type', 'chromosome', 'circular_RNA', 'collected_by',
  'collection_date', 'country', 'dev_stage', 'ecotype', 'environmental_sample', 'focus', 'geo_loc_name', 'germline', 'haplogroup',
  'haplotype', 'host', 'identified_by', 'isolation_source', 'lab_host', 'lat_lon', 'macronuclear', 'mating_type', 'metagenome_source',
  'PCR_conditions', 'PCR_primers', 'plasmid', 'pop_variant', 'proviral', 'rearranged', 'segment', 'serotype', 'serovar', 'sex',
  'specimen_voucher', 'sub_clone', 'sub_species', 'sub_strain', 'submitter_seqid', 'tissue_lib', 'transgenic', 'type_material', 'variety',
  // common non-INSDC keys real tools (SnapGene / ApE / Vector NTI) write as qualifiers
  'ApEinfo_fwdcolor', 'ApEinfo_revcolor', 'ApEinfo_label', 'ApEinfo_graphicformat', 'vntifkey',
])
// Qualifiers that carry no value by definition (INSDC "Value format: none"): GenBank writes them as a bare /key, the .sbd writer as /key="".
// Their empty value IS the qualifier; for every other key an empty value says nothing and stays hidden (703 empty /note entries in the corpus).
const VALUELESS_QUALS = new Set([
  'circular_RNA', 'environmental_sample', 'focus', 'germline', 'macronuclear', 'partial', 'proviral', 'pseudo', 'rearranged',
  'ribosomal_slippage', 'trans_splicing', 'transgenic',
])
// A control / non-printable byte in a value marks it as binary noise, not qualifier text
// (real GenBank text is printable; \t is allowed, hard newlines already end the match).
// oxlint-disable-next-line no-control-regex -- detecting control bytes IS this function's job.
const hasControlChars = (s: string) => /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(s)

/**
 * Where a record's qualifier TEXT begins: at the head length the record itself states (354 bytes
 * plus 62 per segment, `sbdRecordLayout.ts`). A record whose statements contradict each other (no
 * corpus record does) has no text that could be told from its head.
 */
function qualifierTextAt(rec: Uint8Array): number {
  return readRecordLayout(rec)?.headLength ?? rec.length
}

/** A value's bytes read as UTF-8 when they ARE valid UTF-8 (tools that wrote "±" as C2 B1), else
 *  as latin-1, which is how SeqBuilder itself stores accented letters (one byte each). */
//
// Up to TWO rounds: text that passed pLannotate -> SnapGene -> SeqBuilder arrives DOUBLE-encoded
// ("lacZα" stored as C3 8E C2 B1, which one round turns into "lacZÎ±"). A second round is taken only
// when the first result is itself valid UTF-8 in latin-1 range — plain annotation text never is.
function decodeValue(latin1Text: string): string {
  let s = latin1Text
  for (let round = 0; round < 2; round++) {
    if (![...s].some((c) => c.charCodeAt(0) >= 0x80) || [...s].some((c) => c.charCodeAt(0) > 0xff)) break
    try {
      s = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))
    } catch {
      break
    }
  }
  return s
}

/**
 * All qualifiers of ONE feature record (`rec` = the record's exact bytes), keyed by name. Reads the
 * qualifier text with the same grammar the writer emits it with (see ONE GRAMMAR above).
 * Text ends at the record's end, or earlier at the first control byte when the caller could only
 * bound the span by the next record (files without a feature directory).
 */
export function readQualifiers(rec: Uint8Array): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const start = qualifierTextAt(rec)
  let end = start
  while (end < rec.length) {
    const b = rec[end]
    if (b < 0x20 && b !== 0x0d && b !== 0x0a && b !== 0x09) break
    end++
  }
  for (const q of parseQualifierTail(latin1(rec.subarray(start, end)))) {
    const key = q.key
    if (INTERNAL_QUALS.has(key)) continue
    if (!ACCEPTED_QUALS.has(key)) continue // display decision: tool bookkeeping keys are not shown
    let v = decodeValue(q.value)
    if (hasControlChars(v)) continue // a RAW control byte is binary noise; an escaped one is text (below)
    v = decodeEntityText(v).trim()
    if (!v && !VALUELESS_QUALS.has(key)) continue
    if (key === 'note' && v.toLowerCase().startsWith('color:')) continue
    ;(out[key] ??= []).push(v)
  }
  return out
}

/** A segment's stored pair as a 0-based inclusive span; an end beyond the sequence wraps the origin. */
function spanOfSegment(a: number, b: number, seqLen: number): { start: number; end: number; wraps: boolean } {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const wraps = seqLen > 0 && hi > seqLen
  return { start: lo - 1, end: wraps ? hi - seqLen - 1 : hi - 1, wraps }
}

/**
 * Parse a binary DNASTAR `.sbd` into OVE sequenceData.
 *
 * Everything is taken from where the FILE says it is (`sbdContainer.ts`): the residues are the
 * `UVSQ` section, the annotations are the `UVFT` sections in table order. Until 2026-11-22 the
 * sequence was searched behind the text "Written by SeqBuilder" and the records by their signature;
 * 54 of 572 corpus files say "Created by SeqBuilder" and could not be opened at all, and 36 files
 * that hold a sequence without annotations were refused as undecodable. A file without annotations
 * now opens with none: the table states that there are none, so nothing was lost in decoding.
 *
 * Throws when the file is no container (not a SeqBuilder file, or cut off) and when it holds a
 * protein, which this editor does not open.
 */
export function parseSbdBinary(buffer: ArrayBuffer, filename: string): SbdSeqData {
  const bytes = new Uint8Array(buffer)
  const { container } = inspectSbdContainer(bytes)
  const resource = container ? sequenceResource(container) : null
  const seqSection = resource?.sections.find((s) => s.tag === 'UVSQ')
  if (!resource || !seqSection) {
    throw new Error(
      `${filename} is not a readable SeqBuilder file (no sequence section in its directory). ` +
        `If it opens in SeqBuilder, export it as GenBank from there and open that instead.`,
    )
  }
  if (resource.tag === PROTEIN_RESOURCE_TAG) {
    throw new Error(`${filename} holds a protein sequence (${seqSection.length} residues). Only nucleotide sequences can be opened.`)
  }

  // The letters as the file holds them, upper and lower case (23.11.2026: take the case over; the section is plain text, and
  // 368 of 572 corpus files are mixed-case, 154 all lower case). GenBank files keep their case in the same way.
  const sequence = latin1(sectionBytes(bytes, seqSection))
  const seqLen = sequence.length
  const stem = filename.includes('.') ? filename.slice(0, filename.lastIndexOf('.')) : filename
  // What the file SAYS. The wrap-around inference below stays for the few files that carry no
  // SBLinear block (6 of 520): it can only ever turn linear into circular, never the reverse, so
  // it cannot contradict a stated topology.
  let circular = readIsCircular(bytes) === true
  const records: SbdFeature[] = []
  const unlocated: SbdUnlocatedAnnotation[] = []

  for (const section of resource.sections) {
    if (section.tag !== 'UVFT') continue
    const rec = sectionBytes(bytes, section)
    const layout = readRecordLayout(rec)
    if (!layout) {
      throw new Error(`${filename}: the annotation record at byte ${section.offset} contradicts itself (head length against segment count).`)
    }
    const name = readName(rec)
    const type = readType(rec) || 'misc_feature'
    const qualifiers = readQualifiers(rec)

    // An annotation WITHOUT a location (no segment): SeqBuilder keeps the record, there is nothing
    // to place on a map. It is reported instead of placed. Its coordinates used to be read from the
    // qualifier text that stands where a segment would (577990241..1885817611).
    if (layout.segments.length === 0) {
      unlocated.push({ name, type })
      continue
    }

    const spans = layout.segments.map((s) => spanOfSegment(s.a, s.b, seqLen))
    if (spans.some((s) => s.wraps)) circular = true
    // The strand is the direction FIELD. For every corpus record longer than one base it agrees
    // with the order of the pair; for a one-base annotation only the field can say it.
    const reverse = layout.segments[0].reverse
    const feature: SbdFeature = {
      id: sbdRecordId(section.offset),
      name,
      type,
      // 0-based inclusive. An origin-spanning annotation becomes start > end on a circular
      // sequence, exactly what genbankToJson produces, so jsonToGenbank round-trips it.
      start: spans[0].start,
      end: spans[spans.length - 1].end,
      strand: reverse ? -1 : 1,
      forward: !reverse,
    }
    // A JOIN: every segment, in the file's order. OVE draws `locations` and GenBank writes them
    // as join(...); without them the annotation was cut down to its first segment.
    if (spans.length > 1) feature.locations = spans.map((s) => ({ start: s.start, end: s.end }))
    if (Object.keys(qualifiers).length) feature.notes = qualifiers
    records.push(feature)
  }

  const out: SbdSeqData = {
    name: stem,
    circular,
    sequence,
    features: records.filter((f) => !isPrimerType(f.type)),
    primers: records.filter((f) => isPrimerType(f.type)),
  }
  if (unlocated.length) out.unlocated = unlocated
  const header = resource.sections.find((s) => s.tag === 'UVTX')
  if (header) {
    const headerText = sbdHeaderText(sectionBytes(bytes, header))
    if (headerText) out.headerText = headerText
  }
  return out
}

/** The GenBank header a `UVTX` section states, or null for SeqBuilder's empty marker "^^" (anything that does not begin with a LOCUS line). */
export function sbdHeaderText(section: Uint8Array): string | null {
  const text = decodeValue(latin1(section))
  return text.startsWith('LOCUS') ? text : null
}
