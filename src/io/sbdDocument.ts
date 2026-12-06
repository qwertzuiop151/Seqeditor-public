// A `.sbd` as a DOCUMENT OF PARTS, and every write operation as a change to those parts.
//
// The file is a container of sections (`sbdContainer.ts`); four kinds of section are trees of
// blocks (`sbdBlockTree.ts`); an annotation is one `UVFT` section plus one `FXIF` section plus its
// entries in the view state (`UVTL`), all carrying the same OBJECT ID. An operation here changes
// the parts it is about, and `sbdDocumentBytes` writes the file from them. No offset, count or
// length is repaired by hand, because none is stored in the model: they are all computed when the
// file is written. That is the difference to the writer this replaced (a byte patcher, deleted on
// 2026-11-24 after RE7), which patched bytes in place and had to find and correct every pointer
// behind each change; three defects of that kind reached files (issues #83/#84, #112, the tail
// pointers of 2026-08-21).
//
// THE OBJECT ID. A `UVFT` table entry's id is the annotation's object id, and the view state is
// keyed by it (measured 2026-11-22, dev/sbd-re/block-subtree-dump-by-path.py):
//   VSFEAT/STATE     u32 LE number of entries, then per entry u32 LE id, u8 visible. Every record
//                    id has an entry (524 of 525 corpus files with annotations); the ids are
//                    ascending and may have gaps (50 files).
//   VSFSTYLE/STYLE   the SHAPE record of an object: u32 LE id first.
//   OBJINFO/STYLE    the COLOUR record of an object: u32 LE id first.
//   TDATA/STYLE      the per-TYPE default; its first u32 is the id of the last object of that type.
// Ids are 32-bit. The earlier limit of 185 annotations came from reading them as one byte.
//
// WHAT EACH OPERATION REPRODUCES. Deleting, replacing a record, editing bases and adding an
// annotation gave the same bytes as the operations SeqBuilder had accepted from the old writer (RE3
// to RE5), compared file by file on 259 corpus files on 2026-11-22 (that gate went with the old
// writer). Files written by this model opened in SeqBuilder in institute round RE7 (issue #214,
// 2026-11-24).
import {
  inspectSbdContainer,
  partsOfSbdContainer,
  buildSbdContainer,
  checkSbdContainer,
  DATA_MANAGER_TAG,
  type SbdResourceToWrite,
  type SbdSectionToWrite,
} from './sbdContainer.ts'
import { parseBlocks, serializeBlocks, findBlocksUnder, leafBlock, BLOCK_MAGIC, type SbdBlockNode } from './sbdBlockTree.ts'
import { readRecordLayout, RECORD_BASE_BYTES, SEGMENT_BYTES, type SbdRecordSegment } from './sbdRecordLayout.ts'
import { remapCoordinate, type SequenceEdit } from './sbdSequence.ts'

export interface SbdDocument {
  /** Every resource of the file, in order. */
  resources: SbdResourceToWrite[]
  /** The resource holding the sequence and its annotations (one of `resources`). */
  seq: SbdResourceToWrite
}

const u32 = (b: Uint8Array, at: number): number =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
function putU32(b: Uint8Array, at: number, v: number): void {
  b[at] = (v >>> 24) & 0xff
  b[at + 1] = (v >>> 16) & 0xff
  b[at + 2] = (v >>> 8) & 0xff
  b[at + 3] = v & 0xff
}
const u32le = (b: Uint8Array, at: number): number =>
  (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0
function putU32le(b: Uint8Array, at: number, v: number): void {
  b[at] = v & 0xff
  b[at + 1] = (v >>> 8) & 0xff
  b[at + 2] = (v >>> 16) & 0xff
  b[at + 3] = (v >>> 24) & 0xff
}
function latin1(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return s
}

/**
 * Take a file apart. Refuses a file whose own directory is inconsistent: a writer that built on it
 * would carry the inconsistency into a file that looks freshly written.
 */
export function openSbdDocument(bytes: Uint8Array): SbdDocument {
  const { container, problems } = inspectSbdContainer(bytes)
  if (!container) throw new Error(`sbd: this is not a SeqBuilder file (${problems[0] ?? 'no container'}).`)
  if (problems.length) throw new Error(`sbd: the file's directory contradicts itself: ${problems[0]}.`)
  const resources = partsOfSbdContainer(bytes, container)
  const seq = resources.find((r) => r.tag !== DATA_MANAGER_TAG)
  if (!seq || !seq.sections.some((s) => s.tag === 'UVSQ')) throw new Error('sbd: the file holds no sequence section.')
  return { resources, seq }
}

/** Write the file. The result is checked against the container model before it is handed out. */
export function sbdDocumentBytes(doc: SbdDocument): Uint8Array {
  const out = buildSbdContainer(doc.resources)
  const problems = checkSbdContainer(out)
  if (problems.length) throw new Error(`sbd: the written file contradicts itself: ${problems[0]}.`)
  return out
}

function only(doc: SbdDocument, tag: string): SbdSectionToWrite {
  const found = doc.seq.sections.filter((s) => s.tag === tag)
  if (found.length !== 1) throw new Error(`sbd: expected one ${tag} section, found ${found.length}.`)
  return found[0]
}

/** The annotation records (`UVFT` sections), in the file's order. A slot is an index into this. */
export function recordSections(doc: SbdDocument): SbdSectionToWrite[] {
  return doc.seq.sections.filter((s) => s.tag === 'UVFT')
}

function extraSections(doc: SbdDocument): SbdSectionToWrite[] {
  return doc.seq.sections.filter((s) => s.tag === 'FXIF')
}

/** The residues as the file has them (case included). */
export function documentSequence(doc: SbdDocument): string {
  return latin1(only(doc, 'UVSQ').payload)
}

// ---------------------------------------------------------------------------------------------
// Bases
// ---------------------------------------------------------------------------------------------

const SEQ_INFO_LENGTH_AT = 16

/**
 * Insert and/or delete bases. `edit.start` is 1-based.
 *
 * Three places state the result: the residues (`UVSQ`), the base count in the sequence info
 * (`UVSI` + 16), and every coordinate of every segment of every annotation, each moved by the one
 * rule `remapCoordinate`. The named translations (`UVTR`, 9 corpus files) are moved by the same rule.
 */
export function editBases(doc: SbdDocument, edit: SequenceEdit): void {
  const sq = only(doc, 'UVSQ')
  const oldLength = sq.payload.length
  const { start, deleted } = edit
  if (!Number.isInteger(start) || start < 1 || start > oldLength + 1) {
    throw new Error(`sbd: the edit starts at ${start}, outside the sequence (1..${oldLength + 1}).`)
  }
  if (deleted < 0 || start + deleted - 1 > oldLength) throw new Error(`sbd: cannot delete ${deleted} bases at ${start} of ${oldLength}.`)
  for (let i = 0; i < edit.inserted.length; i++) {
    if (edit.inserted.charCodeAt(i) > 0x7f) throw new Error('sbd: a base outside ASCII cannot be stored.')
  }
  const delta = edit.inserted.length - deleted

  const residues = new Uint8Array(oldLength + delta)
  residues.set(sq.payload.subarray(0, start - 1), 0)
  for (let i = 0; i < edit.inserted.length; i++) residues[start - 1 + i] = edit.inserted.charCodeAt(i)
  residues.set(sq.payload.subarray(start - 1 + deleted), start - 1 + edit.inserted.length)

  const si = only(doc, 'UVSI')
  if (u32(si.payload, SEQ_INFO_LENGTH_AT) !== oldLength) {
    throw new Error(`sbd: the sequence info states ${u32(si.payload, SEQ_INFO_LENGTH_AT)} residues, the sequence holds ${oldLength}.`)
  }
  const info = si.payload.slice()
  putU32(info, SEQ_INFO_LENGTH_AT, oldLength + delta)

  const moved: Array<[SbdSectionToWrite, Uint8Array]> = []
  for (const section of recordSections(doc)) {
    const layout = readRecordLayout(section.payload)
    if (!layout) throw new Error('sbd: an annotation record contradicts itself (head length against segment count).')
    let rec: Uint8Array | null = null
    layout.segments.forEach((seg, s) => {
      const at = RECORD_BASE_BYTES + SEGMENT_BYTES * s
      const a = remapCoordinate(seg.a, edit, oldLength)
      const b = remapCoordinate(seg.b, edit, oldLength)
      if (a === seg.a && b === seg.b) return
      rec ??= section.payload.slice()
      putU32(rec, at + 40, a)
      putU32(rec, at + 44, b)
    })
    if (rec) moved.push([section, rec])
  }

  const translations = doc.seq.sections.find((s) => s.tag === 'UVTR')
  const movedTranslations = translations ? remapTranslations(translations.payload, partsOfEdit(sq.payload, edit), oldLength) : null

  // Nothing has been changed up to here: a refusal above leaves the document as it was.
  sq.payload = residues
  si.payload = info
  for (const [section, rec] of moved) section.payload = rec
  if (translations && movedTranslations) translations.payload = movedTranslations
}

/**
 * `UVTR`: "TRHEAD00", u32 0x65, u32 count, then per translation u32 index, u16-length name,
 * u32 1, u32 start, i32 length, "SPLICE00", u32 0.
 *
 * `start` is the 0-based position of the FIRST translated base on the translation's own strand and
 * the length is negative on the reverse strand: "KanR2" is the record 1554..739 (reverse) and its
 * translation states start 1553, length -816 (pRSF Duet-1); "NpmA" is the record 3252..3935 and
 * states start 3251, length 684 (pJF1475). A translation is not tied to a record (3 of the 12
 * translations of the corpus, e.g. "MCS-ORF 1" of pRSF Duet-1, span no record), so it is moved by the
 * bases alone: through every part of the edit in turn (`partsOfEdit`), its lower end to the first
 * base that is left behind a deletion, its upper end to the last base that is left in front of one
 * (a deletion that takes the first bases of a frame shortens it; it never gives start -1).
 */
function remapTranslations(payload: Uint8Array, parts: readonly SequenceEdit[], seqLength: number): Uint8Array {
  const out = payload.slice()
  if (latin1(out.subarray(0, 8)) !== 'TRHEAD00') throw new Error('sbd: the translation section has an unknown layout.')
  const count = u32(out, 12)
  let at = 16
  for (let i = 0; i < count; i++) {
    const nameLength = (out[at + 4] << 8) | out[at + 5]
    const startAt = at + 6 + nameLength + 4
    if (latin1(out.subarray(startAt + 8, startAt + 16)) !== 'SPLICE00' || u32(out, startAt + 16) !== 0) {
      throw new Error('sbd: a translation with splice entries has an unknown layout.')
    }
    const length = u32(out, startAt + 4) | 0
    if (length !== 0) {
      const first = u32(out, startAt) + 1 // 1-based, the base the translation begins at
      const last = length > 0 ? first + length - 1 : first + length + 1
      let lo = Math.min(first, last)
      let hi = Math.max(first, last)
      // The parts are in the coordinates of the sequence BEFORE the edit. Taken from the last to the first, each part leaves the positions of the parts in front of it valid.
      let len = seqLength
      for (let p = parts.length - 1; p >= 0; p--) {
        lo = remapSpanEnd(lo, parts[p], len, 'lo')
        hi = remapSpanEnd(hi, parts[p], len, 'hi')
        len += parts[p].inserted.length - parts[p].deleted
      }
      // a frame whose every base was deleted keeps one base where it stood, never a position before base 1
      if (hi < lo) lo = hi
      lo = Math.max(1, lo)
      hi = Math.max(lo, hi)
      putU32(out, startAt, (length > 0 ? lo : hi) - 1)
      putU32(out, startAt + 4, (length > 0 ? hi - lo + 1 : -(hi - lo + 1)) >>> 0)
    }
    at = startAt + 20
  }
  if (at !== out.length) throw new Error('sbd: the translation section has an unknown layout.')
  return out
}

/**
 * One end of a span moved across one edit. A part that replaces bases by as many bases moves nothing
 * (a substitution keeps every frame). Inside a stretch that is taken out, the lower end goes to the
 * first base behind it and the upper end to the last base in front of it; everywhere else the end
 * moves by `remapCoordinate`, the rule every annotation coordinate follows.
 */
function remapSpanEnd(c: number, edit: SequenceEdit, seqLength: number, side: 'lo' | 'hi'): number {
  const { start, deleted } = edit
  if (deleted === edit.inserted.length) return c
  if (deleted > 0 && c >= start && seqLength > 0) {
    const from = start + Math.floor((c - start) / seqLength) * seqLength
    if (c <= from + deleted - 1) return remapCoordinate(side === 'lo' ? from + deleted : from - 1, edit, seqLength)
  }
  return remapCoordinate(c, edit, seqLength)
}

/** The most work `partsOfEdit` spends on finding the parts (cells of the edit graph it visits), and the most separate changes it looks for. */
const PARTS_WORK_LIMIT = 20_000_000
const PARTS_MAX_CHANGES = 2000

/**
 * The separate changes ONE base edit consists of, in the coordinates of the sequence before it,
 * ordered by position. A save hands over a single replacement from the first to the last changed
 * base (`sbdDiffOps.diffSequence`): two substitutions at 100 and 4000 come as "replace 3901 bases at
 * 100", and a translation inside that stretch collapsed onto base 98 (review level C, c2-02,
 * 06.12.2026). The parts are a shortest edit script between the replaced and the inserted bases in
 * which a substitution is ONE step (edit distance by the Landau-Vishkin furthest-reaching diagonals,
 * O(N*D)): with insertions and deletions alone, a substitution could come out as a deletion here and
 * an insertion a few bases on, and the bases between them would count as moved. A few changed bases
 * cost a few passes over the stretch; where the script would cost more than PARTS_WORK_LIMIT or hold
 * more than PARTS_MAX_CHANGES changes, the edit is taken whole.
 */
export function partsOfEdit(residues: Uint8Array, edit: SequenceEdit): SequenceEdit[] {
  const a = residues.subarray(edit.start - 1, edit.start - 1 + edit.deleted)
  const b = edit.inserted
  const n = a.length
  const m = b.length
  if (n === 0 || m === 0) return [edit]
  // the letters of the file and of the document may differ in case only; that is no change of a base
  const same = (x: number, y: number) => (a[x] | 0x20) === (b.charCodeAt(y) | 0x20)
  const slide = (x: number, k: number) => {
    while (x < n && x - k < m && same(x, x - k)) x++
    return x
  }
  const NONE = -1
  const valid = (x: number, k: number) => x >= 0 && x <= n && x - k >= 0 && x - k <= m
  // the furthest position in `a` reached on diagonal k (= x - y) with e changes, from the row of e - 1: sub, del, ins in this order of preference
  const candidates = (prev: (k: number) => number, k: number): Array<[number, 'sub' | 'del' | 'ins']> => {
    const out: Array<[number, 'sub' | 'del' | 'ins']> = []
    if (prev(k) !== NONE && valid(prev(k) + 1, k)) out.push([prev(k) + 1, 'sub'])
    if (prev(k - 1) !== NONE && valid(prev(k - 1) + 1, k)) out.push([prev(k - 1) + 1, 'del'])
    if (prev(k + 1) !== NONE && valid(prev(k + 1), k)) out.push([prev(k + 1), 'ins'])
    return out
  }
  const maxE = Math.min(n + m, PARTS_MAX_CHANGES, Math.max(16, Math.floor(PARTS_WORK_LIMIT / (n + m))))
  const goal = n - m
  const rows: Int32Array[] = [Int32Array.of(slide(0, 0))] // rows[e][k + e]: diagonals -e..e
  let found = rows[0][0] >= n && goal === 0 ? 0 : -1
  for (let e = 1; e <= maxE && found < 0; e++) {
    const last = rows[e - 1]
    const prev = (k: number) => (k >= -(e - 1) && k <= e - 1 ? last[k + e - 1] : NONE)
    const row = new Int32Array(2 * e + 1).fill(NONE)
    for (let k = -e; k <= e; k++) {
      const c = candidates(prev, k)
      if (!c.length) continue
      row[k + e] = slide(Math.max(...c.map((x) => x[0])), k)
    }
    rows.push(row)
    if (Math.abs(goal) <= e && row[goal + e] >= n) found = e
  }
  if (found < 0) return [edit]
  // Back through the rows: each change is one base of `a` replaced, taken out, or one base of `b` put in front of a base of `a`.
  const steps: Array<{ at: number; deleted: number; insert?: number }> = []
  let k = goal
  for (let e = found; e > 0; e--) {
    const last = rows[e - 1]
    const prev = (j: number) => (j >= -(e - 1) && j <= e - 1 ? last[j + e - 1] : NONE)
    const c = candidates(prev, k)
    const x0 = Math.max(...c.map((p) => p[0]))
    const op = c.find((p) => p[0] === x0)![1]
    const y0 = x0 - k
    if (op === 'sub') steps.push({ at: x0 - 1, deleted: 1, insert: y0 - 1 })
    else if (op === 'del') steps.push({ at: x0 - 1, deleted: 1 })
    else steps.push({ at: x0, deleted: 0, insert: y0 - 1 })
    k = op === 'sub' ? k : op === 'del' ? k - 1 : k + 1
  }
  steps.reverse()
  const parts: SequenceEdit[] = []
  for (const s of steps) {
    const last = parts[parts.length - 1]
    const at = edit.start + s.at
    const put = s.insert === undefined ? '' : b[s.insert]
    if (last && last.start + last.deleted === at) {
      last.deleted += s.deleted
      last.inserted += put
    } else {
      parts.push({ start: at, deleted: s.deleted, inserted: put })
    }
  }
  return parts
}

// ---------------------------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------------------------

/** Replace the record of slot `slot` (rename, retype, move, new qualifier text). */
export function replaceRecord(doc: SbdDocument, slot: number, record: Uint8Array): void {
  const records = recordSections(doc)
  if (!Number.isInteger(slot) || slot < 0 || slot >= records.length) throw new Error(`sbd: slot ${slot} is out of range (0..${records.length - 1}).`)
  records[slot].payload = record
}

/** `FXIF` content of an annotation without extra information: magic + `IgnoreXI` block of one byte. */
export const IGNORE_EXTRA_INFO: Uint8Array = (() => {
  const block = serializeBlocks([leafBlock('IgnoreXI', new Uint8Array([1]))])
  const out = new Uint8Array(BLOCK_MAGIC.length + block.length)
  out.set(BLOCK_MAGIC, 0)
  out.set(block, BLOCK_MAGIC.length)
  return out
})()

/**
 * A record with these segments instead of its own: the head is rebuilt (segment count, head length,
 * one 62-byte block per segment), the name, type and qualifier text are kept.
 *
 * A segment that existed keeps its block (and with it its extra-info mark); a new one gets a block
 * without the mark.
 */
export function recordWithSegments(record: Uint8Array, segments: readonly Pick<SbdRecordSegment, 'a' | 'b' | 'reverse'>[]): Uint8Array {
  const layout = readRecordLayout(record)
  if (!layout) throw new Error('sbd: an annotation record contradicts itself (head length against segment count).')
  const headLength = RECORD_BASE_BYTES + SEGMENT_BYTES * segments.length
  const text = record.subarray(layout.headLength)
  const out = new Uint8Array(headLength + text.length)
  out.set(record.subarray(0, RECORD_BASE_BYTES), 0)
  out[264] = (headLength >>> 8) & 0xff
  out[265] = headLength & 0xff
  putU32(out, 350, segments.length)
  segments.forEach((seg, s) => {
    const at = RECORD_BASE_BYTES + SEGMENT_BYTES * s
    if (s < layout.segments.length) out.set(record.subarray(at, at + SEGMENT_BYTES), at)
    else out[at + 51] = 1 // the constant u16 1 behind the direction
    putU32(out, at + 40, seg.a)
    putU32(out, at + 44, seg.b)
    out[at + 48] = 0
    out[at + 49] = seg.reverse ? 1 : 0
  })
  out.set(text, headLength)
  return out
}

/**
 * State that the annotation of slot `slot` carries no extra information (`IgnoreXI`). Needed when
 * the NUMBER of its segments changes: the extra-info section holds one `SegXInfo` per segment, and
 * a record with a different number of segments must not keep it.
 */
export function clearExtraInfo(doc: SbdDocument, slot: number): void {
  const extras = extraSections(doc)
  if (!extras[slot]) throw new Error(`sbd: slot ${slot} has no extra-info section.`)
  extras[slot].payload = IGNORE_EXTRA_INFO
}

/**
 * Remove the annotation of slot `slot`: its record and its extra-info section.
 *
 * The ids of the extra-info sections are a dense run in every corpus file and stay one after the
 * removal; the record ids are the object ids and are never renumbered (the view state keeps the
 * entry of a deleted object, exactly as SeqBuilder's own delete leaves it). The LAST annotation can
 * be removed: with no annotation left the table simply lists none, as in the 36 corpus files that
 * hold a sequence without annotations.
 */
export function deleteAnnotation(doc: SbdDocument, slot: number): void {
  const records = recordSections(doc)
  const extras = extraSections(doc)
  if (records.length !== extras.length) throw new Error(`sbd: ${records.length} records against ${extras.length} extra-info sections.`)
  if (!Number.isInteger(slot) || slot < 0 || slot >= records.length) throw new Error(`sbd: slot ${slot} is out of range (0..${records.length - 1}).`)
  const dense = extras.every((e, i) => e.id === extras[0].id + i)
  const firstId = extras[0].id
  const gone = new Set<SbdSectionToWrite>([records[slot], extras[slot]])
  doc.seq.sections = doc.seq.sections.filter((s) => !gone.has(s))
  if (dense) extraSections(doc).forEach((e, i) => (e.id = firstId + i))
}

// ---------------------------------------------------------------------------------------------
// Adding annotations
// ---------------------------------------------------------------------------------------------

/** How an added annotation is drawn in SeqBuilder: its own colour and shape record. */
export interface SbdObjectStyle {
  fill: [number, number, number]
  outline: [number, number, number]
  outlineOn: boolean
  /** SeqBuilder's shape number; 6 is its default. */
  shape: number
}

export interface SbdAnnotationToAdd {
  record: Uint8Array
  /** Omit to add no style records (SeqBuilder's own feature add writes none). */
  style?: SbdObjectStyle
}

const VIEW_ENTRY_BYTES = 5

function colourStyle(id: number, s: SbdObjectStyle): Uint8Array {
  const out = new Uint8Array(35)
  putU32le(out, 0, id)
  putU32le(out, 4, 9)
  out[8] = s.outlineOn ? 1 : 0
  out.set(s.outline, 9)
  out.set([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf0, 0x3f], 12) // line width, IEEE double 1.0
  out[20] = 1
  out.set(s.fill, 21)
  out[24] = 0
  out.set([0xc0, 0xc0, 0xc0], 25)
  return out
}

function shapeStyle(id: number, shape: number): Uint8Array {
  const out = new Uint8Array(34)
  putU32le(out, 0, id)
  putU32le(out, 4, shape)
  putU32le(out, 8, 1)
  putU32le(out, 12, 2)
  putU32le(out, 16, 1)
  const ext = 'STYLEEXT'
  for (let i = 0; i < ext.length; i++) out[20 + i] = ext.charCodeAt(i)
  putU32le(out, 28, 2)
  out[32] = 1
  out[33] = 0
  return out
}

function recordType(record: Uint8Array): string {
  const n = record[266]
  return latin1(record.subarray(267, 267 + Math.min(n, 60)))
}

/** The view state tree of the document, parsed once for a batch of changes. */
function viewState(doc: SbdDocument): { section: SbdSectionToWrite; tree: SbdBlockNode[] } {
  const section = only(doc, 'UVTL')
  for (let i = 0; i < BLOCK_MAGIC.length; i++) {
    if (section.payload[i] !== BLOCK_MAGIC[i]) throw new Error('sbd: the view state section does not begin with its format mark.')
  }
  const tree = parseBlocks(section.payload, BLOCK_MAGIC.length)
  if (!tree) throw new Error('sbd: the view state section is not an exact chain of blocks.')
  return { section, tree }
}

function storeViewState(section: SbdSectionToWrite, tree: SbdBlockNode[]): void {
  const blocks = serializeBlocks(tree)
  const out = new Uint8Array(BLOCK_MAGIC.length + blocks.length)
  out.set(BLOCK_MAGIC, 0)
  out.set(blocks, BLOCK_MAGIC.length)
  section.payload = out
}

/**
 * Append annotations. Returns the object id and the slot of each, in the order given.
 *
 * Per annotation: a `UVFT` section (the record) and a `FXIF` section, both behind the existing
 * ones; in every view's `VSFEAT/STATE` a visible entry under a new object id; in every
 * `TYPEINFO/TDATA` of the record's type that id as the type's last object; and, when a style is
 * given, a colour record in every `OBJINFO` and a shape record in every `VSFSTYLE`.
 */
export function addAnnotations(doc: SbdDocument, items: readonly SbdAnnotationToAdd[]): { id: number; slot: number }[] {
  if (items.length === 0) return []
  const { section, tree } = viewState(doc)
  const states = findBlocksUnder(tree, 'VSFEAT', 'STATE')
  if (states.length === 0) throw new Error('sbd: the view state holds no annotation list.')
  let highestId = -1
  for (const s of states) {
    const count = s.children ? -1 : u32le(s.payload, 0)
    if (count < 0 || s.payload.length !== 4 + VIEW_ENTRY_BYTES * count) throw new Error('sbd: an annotation list of the view state has an unknown layout.')
    for (let i = 0; i < count; i++) highestId = Math.max(highestId, u32le(s.payload, 4 + VIEW_ENTRY_BYTES * i))
  }
  const typeDefaults = findBlocksUnder(tree, 'TYPEINFO', 'TDATA')
  const colourTables = findBlocksUnder(tree, 'VSSTYLE', 'OBJINFO')
  const shapeTables = findBlocksUnder(tree, 'VSFEAT', 'VSFSTYLE')

  const records = recordSections(doc)
  const extras = extraSections(doc)
  if (records.length !== extras.length) throw new Error(`sbd: ${records.length} records against ${extras.length} extra-info sections.`)
  const stamp = only(doc, 'UVSQ').stamp
  // A new object gets the id above every id in use: in the lists, in the records, and in the style
  // tables, which can still hold the record of an object that no longer exists (a file whose
  // annotations were all deleted keeps their colour records). In SeqBuilder's own add
  // (pDC128_01 -> _02) that is the id it chose.
  for (const r of records) highestId = Math.max(highestId, r.id)
  for (const table of shapeTables) for (const c of table.children ?? []) highestId = Math.max(highestId, u32le(c.payload, 0))
  for (const table of colourTables) {
    let prev = -1
    for (const c of table.children ?? []) {
      const cid = u32le(c.payload, 0)
      if (cid < prev) break // only the first ascending run belongs to the annotations
      highestId = Math.max(highestId, cid)
      prev = cid
    }
  }
  let nextId = highestId + 1
  let nextExtraId = extras.length ? extras[extras.length - 1].id + 1 : 1

  const out: { id: number; slot: number }[] = []
  const newRecords: SbdSectionToWrite[] = []
  const newExtras: SbdSectionToWrite[] = []
  for (const item of items) {
    const id = nextId++
    newRecords.push({ tag: 'UVFT', id, stamp, payload: item.record })
    newExtras.push({ tag: 'FXIF', id: nextExtraId++, stamp, payload: IGNORE_EXTRA_INFO })
    out.push({ id, slot: records.length + newRecords.length - 1 })

    for (const s of states) {
      const grown = new Uint8Array(s.payload.length + VIEW_ENTRY_BYTES)
      grown.set(s.payload, 0)
      putU32le(grown, 0, u32le(s.payload, 0) + 1)
      putU32le(grown, s.payload.length, id)
      grown[s.payload.length + 4] = 1
      s.payload = grown
    }

    const type = recordType(item.record)
    for (const t of typeDefaults) {
      const info = t.children?.find((c) => c.tag === 'TINFO')
      const style = t.children?.find((c) => c.tag === 'STYLE')
      if (!info || !style || info.children || style.children) continue
      const nameLength = u32le(info.payload, 0)
      if (latin1(info.payload.subarray(4, 4 + nameLength)) !== type) continue
      const next = style.payload.slice()
      putU32le(next, 0, id)
      style.payload = next
    }

    if (item.style) {
      for (const table of colourTables) {
        const children = (table.children ??= [])
        // Behind the first ascending run of ids: the table holds several runs, and the first is
        // the one SeqBuilder's own add extends.
        let at = 0
        let prev = -1
        while (at < children.length) {
          const cid = u32le(children[at].payload, 0)
          if (cid < prev) break
          if (cid === id) throw new Error(`sbd: object ${id} already has a colour record.`)
          prev = cid
          at++
        }
        children.splice(at, 0, leafBlock('STYLE', colourStyle(id, item.style)))
      }
      for (const table of shapeTables) {
        ;(table.children ??= []).push(leafBlock('STYLE', shapeStyle(id, item.style.shape)))
      }
    }
  }

  // Sections: records behind the last record (or behind the sequence info when there is none),
  // extra-info sections behind the last of their kind (or directly behind the records).
  const sections = doc.seq.sections.slice()
  const lastIndexOf = (tag: string): number => sections.map((s) => s.tag).lastIndexOf(tag)
  const recordAt = (records.length ? lastIndexOf('UVFT') : lastIndexOf('UVSI')) + 1
  sections.splice(recordAt, 0, ...newRecords)
  const extraAt = (extras.length ? lastIndexOf('FXIF') : lastIndexOf('UVFT')) + 1
  sections.splice(extraAt, 0, ...newExtras)
  doc.seq.sections = sections
  storeViewState(section, tree)
  return out
}

// ---------------------------------------------------------------------------------------------
// Topology
// ---------------------------------------------------------------------------------------------

/** The topology the file states (`SBLinear`: 0 circular, 1 linear), or null when it states none. */
export function documentIsCircular(doc: SbdDocument): boolean | null {
  const { tree } = viewState(doc)
  const flag = tree.find((n) => n.tag === 'SBLinear' && !n.children && n.payload.length === 1)
  return flag ? flag.payload[0] === 0 : null
}

/**
 * State which file this is, as SeqBuilder states it on every save: the name of the sequence resource
 * (root directory, 40-byte field: length byte + text) and `UVCB/ComInfo/SeqName` (u32 LE length +
 * text) are the file's name without its extension, `UVTL/fileinf` (u32 LE length + text + ff ff ff ff)
 * is the path it was saved to. Measured 2026-11-27 on four SeqBuilder files (the shipped seed,
 * pDC128, GUS5telf, pDC128_11_delFWD): in each the three agree, and only the path's length varies.
 * A file written from a seed that is not stated this way keeps the SEED's name and path.
 *
 * `name`, `fieldName` (the name as the 40-byte resource field can hold it, at most 39 bytes) and
 * `path` are the bytes to store.
 */
export function setDocumentIdentity(doc: SbdDocument, name: Uint8Array, fieldName: Uint8Array, path: Uint8Array): void {
  if (fieldName.length > 39) throw new Error('sbd: a resource name holds at most 39 bytes.')
  const field = new Uint8Array(40)
  field[0] = fieldName.length
  field.set(fieldName, 1)
  doc.seq.nameField = field

  const common = only(doc, 'UVCB')
  for (let i = 0; i < BLOCK_MAGIC.length; i++) {
    if (common.payload[i] !== BLOCK_MAGIC[i]) throw new Error('sbd: the common block section does not begin with its format mark.')
  }
  const commonTree = parseBlocks(common.payload, BLOCK_MAGIC.length)
  if (!commonTree) throw new Error('sbd: the common block section is not an exact chain of blocks.')
  const seqName = findBlocksUnder(commonTree, 'ComInfo', 'SeqName')
  if (seqName.length !== 1) throw new Error(`sbd: expected one SeqName block, found ${seqName.length}.`)
  const nameValue = new Uint8Array(4 + name.length)
  putU32le(nameValue, 0, name.length)
  nameValue.set(name, 4)
  seqName[0].payload = nameValue
  storeViewState(common, commonTree)

  const { section, tree } = viewState(doc)
  const fileinf = tree.filter((n) => n.tag === 'fileinf' && !n.children)
  if (fileinf.length !== 1) throw new Error(`sbd: expected one fileinf block, found ${fileinf.length}.`)
  const pathValue = new Uint8Array(4 + path.length + 4).fill(0xff)
  putU32le(pathValue, 0, path.length)
  pathValue.set(path, 4)
  fileinf[0].payload = pathValue
  storeViewState(section, tree)
}

/**
 * State the GenBank header the file carries (`UVTX`), as SeqBuilder keeps the header of a file it
 * imported: the header lines, each ended by CR LF. An empty header is SeqBuilder's own marker "^^"
 * (146 of 572 corpus files, among them GUS5telf.sbd).
 */
export function setDocumentHeaderText(doc: SbdDocument, header: Uint8Array | null): void {
  only(doc, 'UVTX').payload = header && header.length ? header : Uint8Array.of(0x5e, 0x5e, 0x0d, 0x0a)
}

/** State the topology. Refuses a file without the block (6 of 520 corpus files). */
export function setDocumentTopology(doc: SbdDocument, circular: boolean): void {
  const { section, tree } = viewState(doc)
  const flag = tree.find((n) => n.tag === 'SBLinear' && !n.children && n.payload.length === 1)
  if (!flag) throw new Error('This .sbd does not state a topology (it has no SBLinear block), so the change cannot be written to it.')
  flag.payload = new Uint8Array([circular ? 0 : 1])
  storeViewState(section, tree)
}
