// A selection in the alignment panel: a block of rows x columns, and what Copy puts on the clipboard.
//
// WHY (16.11.2026: "BASEN SIND IMMERNOCH NICHT KOPIERBAR ALS STRING"): the rows are drawn on a
// canvas since the scroll-performance work of 04.11., so the browser's own text selection has nothing to
// select, and the panel had no selection of its own. Pure, so what is copied is tested without a DOM.

import { toAlignedIdx } from './feature-utils'

/** A block of the panel's rows (member indices of one group, reference = 0) and columns, inclusive. */
export interface AlignSelection {
  key: string
  r0: number
  r1: number
  c0: number
  c1: number
}

/** True when two alignment selections cover the exact same group, rows, and columns. */
export function isSameAlignSelection(a: AlignSelection | null, b: AlignSelection | null): boolean {
  if (!a || !b) return false
  return a.key === b.key && a.r0 === b.r0 && a.r1 === b.r1 && a.c0 === b.c0 && a.c1 === b.c1
}

/**
 * Issue #231: select a reference feature's exact nucleotide column span across ALL rows (reference +
 * every aligned clone) so clone start/end boundaries relative to the feature read at single-base resolution.
 */
export function selectionForFeature(
  key: string,
  rowCount: number,
  reference: string,
  feat: { start: number; end: number },
): AlignSelection | null {
  if (rowCount <= 0 || !reference.length) return null
  const start = Math.max(1, Math.min(feat.start, feat.end))
  const end = Math.max(start, Math.max(feat.start, feat.end))
  const c0 = toAlignedIdx(start, reference)
  const c1 = toAlignedIdx(end, reference)
  if (c0 < 0 || c1 < c0) return null
  return { key, r0: 0, r1: rowCount - 1, c0, c1 }
}

/** The block between an anchor cell and the cell under the pointer, in either direction. */
export function blockBetween(key: string, a: { row: number; col: number }, b: { row: number; col: number }): AlignSelection {
  return {
    key,
    r0: Math.min(a.row, b.row),
    r1: Math.max(a.row, b.row),
    c0: Math.min(a.col, b.col),
    c1: Math.max(a.col, b.col),
  }
}

/** The bases of one row inside the columns [c0, c1], gap columns left out (the bases as drawn). */
export function basesIn(row: string, c0: number, c1: number): string {
  return row.slice(c0, c1 + 1).replace(/-/g, '')
}

/**
 * What Copy writes: the bases of ONE row as a plain string; for several rows one FASTA record per row
 * that has bases in the columns (`>name construct a-b`), each the bases as drawn, gaps left out.
 * Empty when the block holds no base.
 */
export function selectionText(rows: Array<{ name: string; seq: string }>, sel: AlignSelection, reference: string): string {
  const picked = rows.slice(sel.r0, sel.r1 + 1).map((r) => ({ name: r.name, bases: basesIn(r.seq, sel.c0, sel.c1) }))
  if (picked.length === 1) return picked[0].bases
  const range = constructRange(reference, sel.c0, sel.c1)
  const where = range ? ` ${range[0]}-${range[1]}` : ''
  return picked
    .filter((p) => p.bases)
    .map((p) => `>${p.name}${where}\n${p.bases}`)
    .join('\n')
}

/** Number of bases Copy would write (all rows of the block together). */
export function selectedBaseCount(rows: Array<{ seq: string }>, sel: AlignSelection): number {
  let n = 0
  for (let r = sel.r0; r <= sel.r1 && r < rows.length; r++) n += basesIn(rows[r].seq, sel.c0, sel.c1).length
  return n
}

/**
 * The construct positions (1-based, inclusive) the columns [c0, c1] cover, read off the reference row;
 * null when every column is an insertion column. A block that begins in insertion columns starts at the
 * construct base after them.
 */
export function constructRange(reference: string, c0: number, c1: number): [number, number] | null {
  let pos = 0
  for (let c = 0; c < c0 && c < reference.length; c++) if (reference[c] !== '-') pos++
  let first = 0, last = 0
  for (let c = c0; c <= c1 && c < reference.length; c++) {
    if (reference[c] === '-') continue
    pos++
    if (!first) first = pos
    last = pos
  }
  return first ? [first, last] : null
}
