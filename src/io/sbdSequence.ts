// Inserting and deleting BASES in a .sbd — the sequence itself, and every coordinate that follows it.
//
// This is the operation with the widest blast radius. A delete or a rename touches one record; an
// indel moves the ground under every annotation in the file, and gets it wrong silently if the
// coordinate rule is even slightly off. So the rule below is not derived from how coordinates
// "should" work — it is read off the two real SeqBuilder pairs in the corpus and then checked
// against all 54 records of each (by a corpus script of the old writer, deleted 2026-11-24; the
// writer now is `sbdDocument.editBases`, which moves every coordinate by `remapCoordinate` below):
//
//     pDC128_07 -> _08   insert 10 A at the front     all 54 coordinate pairs +10
//     pDC128_08 -> _09   delete bases 2000..2009      45 pairs changed, 9 untouched
//
// What those pairs establish:
//   · The sequence is its own section (`UVSQ`); only its length changes.
//   · No record changes length: a record is fixed-width in its coordinate fields, so an indel never
//     resizes one. (Offsets are not stored in the document model; they are computed on writing.)
//   · Coordinates live in an UNROLLED space that can exceed the sequence length: `pUC19` is stored
//     as (4016, 6527) on a 4410-base plasmid because it wraps the origin, and deleting ten bases at
//     2000 moved it to (4006, 6507) — start by -10, end by -20. The end passed the deleted region
//     TWICE, once per lap. Any rule that clamps coordinates to the sequence length gets this wrong
//     while looking right on every non-wrapping feature in the file.

/** A base edit: at `start` (1-based), remove `deleted` bases and put `inserted` in their place. */
export interface SequenceEdit {
  start: number
  deleted: number
  inserted: string
}

export interface SequenceSpan {
  /** Byte offset of the first base. */
  at: number
  /** Number of bases. */
  length: number
}

const PRODUCER = 'Written by SeqBuilder'
const IS_BASE = (c: number): boolean =>
  c === 65 || c === 67 || c === 71 || c === 84 || c === 78 || // ACGTN
  c === 97 || c === 99 || c === 103 || c === 116 || c === 110 // acgtn

function latin1(buf: Uint8Array, from = 0, to = buf.length): string {
  let out = ''
  for (let i = from; i < to; i++) out += String.fromCharCode(buf[i])
  return out
}

/**
 * Where the stored sequence begins and how long it is.
 *
 * Anchored on the producer string exactly like the reader (`sbdBinary.extractRawSeq`), NOT on "the
 * longest run of ACGT in the file". The file also embeds a GenBank rendering of itself, which
 * contains bases too; a longest-run heuristic can land in the wrong one, and a writer that edits the
 * wrong copy produces a file whose two representations disagree.
 */
export function findSequenceSpan(buf: Uint8Array): SequenceSpan | null {
  const head = latin1(buf, 0, Math.min(buf.length, 8192))
  const marker = head.indexOf(PRODUCER)
  if (marker < 0) return null
  let at = marker + PRODUCER.length
  const version = /\d+\.\d+[\d.]*/.exec(head.slice(at))
  if (version) at += version.index + version[0].length
  while (at < buf.length && !IS_BASE(buf[at])) at++
  let end = at
  while (end < buf.length && IS_BASE(buf[end])) end++
  return end > at ? { at, length: end - at } : null
}

/**
 * Move one stored coordinate across a base edit.
 *
 * `c` is 1-based and may exceed `seqLength` — that is how an origin-spanning annotation is stored.
 * The edit therefore repeats every `seqLength` bases in that unrolled space, and a coordinate is
 * shifted once per repeat it has passed. Exported because it is the part worth testing on its own.
 */
export function remapCoordinate(c: number, edit: SequenceEdit, seqLength: number): number {
  const { start, deleted } = edit
  const inserted = edit.inserted.length
  if (c < start) return c
  if (seqLength <= 0) return c
  const delta = inserted - deleted
  let out = c
  for (let lap = 0; ; lap++) {
    const from = start + lap * seqLength
    if (from > c) break
    // Inside a removed stretch: the annotation collapses to the base in front of it, which is what
    // SeqBuilder did to `L4440` (1984, 2001) -> (1984, 1999).
    if (deleted > 0 && c <= from + deleted - 1) return from - 1
    out += delta
  }
  return out
}

export interface SpliceSequenceResult {
  buffer: Uint8Array
  /** How many bases the sequence gained (negative when it lost some). */
  delta: number
  /** The sequence length after the edit. */
  length: number
}

/**
 * Apply `edit` to the stored bases and return the new buffer — SEQUENCE ONLY.
 *
 * Deliberately does not touch the directories or the records, so this stays a function about bytes.
 * The save path does not use it (it edits the `UVSQ` section, `sbdDocument.editBases`); dev scripts
 * and its own tests do.
 */
export function spliceSequenceBytes(buf: Uint8Array, edit: SequenceEdit): SpliceSequenceResult {
  const span = findSequenceSpan(buf)
  if (!span) throw new Error('sbd: no stored sequence found (no producer string?)')
  const { start, deleted } = edit
  if (!Number.isInteger(start) || start < 1 || start > span.length + 1) {
    throw new Error(`sbd: edit starts at ${start}, outside the sequence (1..${span.length + 1})`)
  }
  if (deleted < 0 || start + deleted - 1 > span.length) {
    throw new Error(`sbd: cannot delete ${deleted} bases at ${start} of ${span.length}`)
  }
  for (const c of edit.inserted) {
    if (!IS_BASE(c.charCodeAt(0))) throw new Error(`sbd: "${c}" is not a base this format stores`)
  }

  const cutFrom = span.at + (start - 1)
  const cutTo = cutFrom + deleted
  const delta = edit.inserted.length - deleted
  const out = new Uint8Array(buf.length + delta)
  out.set(buf.subarray(0, cutFrom), 0)
  for (let i = 0; i < edit.inserted.length; i++) out[cutFrom + i] = edit.inserted.charCodeAt(i)
  out.set(buf.subarray(cutTo), cutFrom + edit.inserted.length)
  return { buffer: out, delta, length: span.length + delta }
}
