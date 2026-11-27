// FB-18 Designer — pure model helpers. NO React, NO DOM, NO store: every function
// takes a Design and returns a NEW Design (immutable), so all of it is unit-testable
// under vitest `environment: 'node'` (there is no DOM to render the component in).
//
// The drag/insert/resize/reorder MATH lives here on purpose — the component stays a
// thin view that calls these. `reorderBox` drives the drag-reorder UI shipped in FB-23
// (DesignEditor.tsx:193).

import { DESIGN_VERSION, type Design, type DesignBox } from './designTypes'
import { clamp } from '../util/num'
import { makeIdFactory } from '../util/id'

// A box's minimum length in abstract units — small enough to be a thin marker, large
// enough to stay grabbable/visible. Default length for a freshly inserted box.
export const MIN_BOX_LENGTH = 20
export const DEFAULT_BOX_LENGTH = 120

// Default view scale: abstract units → pixels. Kept here (not hard-coded in the
// component) so it is shared and a future zoom just varies this number.
export const DEFAULT_PX_PER_UNIT = 1.5

// By-index fallback fill palette (used when a box has no explicit `color`). Muted,
// readable-on-dark hues; distinct enough to tell adjacent boxes apart.
export const PALETTE = [
  '#7FB2E5', // blue
  '#8FCB9B', // green
  '#E5B25D', // amber
  '#C98FD1', // violet
  '#E58F8F', // red
  '#5FC9C4', // teal
  '#D1A17F', // tan
  '#9FA8DA', // indigo
] as const

export function colorForIndex(index: number): string {
  return PALETTE[((index % PALETTE.length) + PALETTE.length) % PALETTE.length]
}

// Monotonic id source. Ids only need to be unique within a session (they are opaque
// keys, not persisted-order); a counter keeps them stable and collision-free without
// pulling in Date.now()/Math.random().
export const newBoxId = makeIdFactory('box')

// Build a box with sensible defaults; `overrides` win (including an explicit id, e.g.
// when loading a saved design).
export function makeBox(overrides: Partial<DesignBox> = {}): DesignBox {
  return {
    id: newBoxId(),
    name: 'New element',
    length: DEFAULT_BOX_LENGTH,
    direction: 'none',
    ...overrides,
  }
}

// A brand-new design starts with exactly ONE named box (per the user requirement).
export function createEmptyDesign(title = 'Untitled design'): Design {
  return { designVersion: DESIGN_VERSION, title, boxes: [makeBox()] }
}

// Round + floor a length to a valid box length.
export function clampLength(length: number): number {
  return Math.max(MIN_BOX_LENGTH, Math.round(length))
}

// --- geometry (pure, so drag math is testable) ---

// On-screen width in px for a given abstract length at the current scale.
export function widthForLength(length: number, pxPerUnit: number): number {
  return length * pxPerUnit
}

// New length after dragging a box's right edge by `deltaPx` at the current scale.
// Converts the pixel delta back into abstract units and clamps.
export function resizeLengthByPixels(startLength: number, deltaPx: number, pxPerUnit: number): number {
  return clampLength(startLength + deltaPx / pxPerUnit)
}

// Given the ordered on-screen widths (px) of the boxes and a pointer x measured from
// the track's left edge (px), return the INSERTION index (0..n) the pointer is over,
// using each box's midpoint. Used for future drag-reorder and drop-target hinting.
export function dropIndexForX(widthsPx: number[], xPx: number): number {
  let acc = 0
  for (let i = 0; i < widthsPx.length; i++) {
    if (xPx < acc + widthsPx[i] / 2) return i
    acc += widthsPx[i]
  }
  return widthsPx.length
}

/**
 * The INSERTION index (0..n) under a pointer at x, from where the blocks REALLY are on screen (the
 * left and right edge of each, in the same coordinates as x): before the first block whose middle
 * lies right of the pointer.
 *
 * `dropIndexForX` adds up widths as if the blocks touched. They do not: every block is followed by
 * its 24 px insert handle, so from the fourth default block on the answer was a slot too far right,
 * and the highlighted gap was not the one under the pointer (whole-app review 22.11.2026).
 */
export function dropIndexForRects(rects: { left: number; right: number }[], x: number): number {
  for (let i = 0; i < rects.length; i++) {
    if (x < (rects[i].left + rects[i].right) / 2) return i
  }
  return rects.length
}

// --- immutable box operations (each returns a new Design) ---

function mapBox(design: Design, id: string, fn: (b: DesignBox) => DesignBox): Design {
  // A block that is no longer there (removed by an undo while its name was being typed) changes
  // nothing, and says so by returning the SAME design: the caller then has no edit to record.
  if (!design.boxes.some((b) => b.id === id)) return design
  return { ...design, boxes: design.boxes.map((b) => (b.id === id ? fn(b) : b)) }
}

// Insert `box` at `index` (clamped to 0..length, so both ends and between any pair
// are valid). Defaults to a fresh box when none is supplied.
export function insertBox(design: Design, index: number, box: DesignBox = makeBox()): Design {
  const i = clamp(index, 0, design.boxes.length)
  return { ...design, boxes: [...design.boxes.slice(0, i), box, ...design.boxes.slice(i)] }
}

export function removeBox(design: Design, id: string): Design {
  return { ...design, boxes: design.boxes.filter((b) => b.id !== id) }
}

export function resizeBox(design: Design, id: string, length: number): Design {
  return mapBox(design, id, (b) => ({ ...b, length: clampLength(length) }))
}

export function renameBox(design: Design, id: string, name: string): Design {
  return mapBox(design, id, (b) => ({ ...b, name }))
}

// Patch arbitrary box fields (colour, note, type, direction). The id is never
// changed even if the patch tries to.
export function updateBox(design: Design, id: string, patch: Partial<DesignBox>): Design {
  return mapBox(design, id, (b) => ({ ...b, ...patch, id: b.id }))
}

// Move the box at `fromIndex` to `toIndex` (splice semantics: remove first, then
// insert at the clamped destination). No-op when indices are out of range or equal.
export function reorderBox(design: Design, fromIndex: number, toIndex: number): Design {
  const n = design.boxes.length
  if (fromIndex < 0 || fromIndex >= n) return design
  const to = clamp(toIndex, 0, n - 1)
  if (to === fromIndex) return design
  const boxes = design.boxes.slice()
  const [moved] = boxes.splice(fromIndex, 1)
  boxes.splice(to, 0, moved)
  return { ...design, boxes }
}

// Convert a pre-removal INSERTION index (0..n, e.g. from dropIndexForX) into the
// post-removal destination index reorderBox expects, given the dragged box's current
// index. Keeps drag-reorder callers from getting the off-by-one wrong.
export function insertionToReorderIndex(fromIndex: number, insertionIndex: number): number {
  return insertionIndex > fromIndex ? insertionIndex - 1 : insertionIndex
}

export function setTitle(design: Design, title: string): Design {
  return { ...design, title }
}

// --- box type vocabulary (FB-19) ---

// Feature types offered in the Designer's type dropdown, ordered by how often they
// come up in construct planning (NOT alphabetical): the everyday ones (CDS, promoter,
// terminator, …) sit at the TOP so they're nearest the pointer, and you scroll down
// for the rarer/more specific keys. Names follow the SnapGene/OVE convention so a box's
// type round-trips as the GenBank feature key on export (designToSkeletonSequence).
export const DESIGN_TYPE_OPTIONS = [
  'CDS',
  'promoter',
  'terminator',
  'RBS',
  'gene',
  'misc_feature',
  'primer_bind',
  'rep_origin',
  'protein_bind',
  'regulatory',
  'polyA_signal',
  'enhancer',
  "5'UTR",
  "3'UTR",
  'sig_peptide',
  'mat_peptide',
  'oriT',
  'mobile_element',
  'LTR',
  'misc_RNA',
  'ncRNA',
  'mRNA',
  'tRNA',
  'rRNA',
  'intron',
  'exon',
  'repeat_region',
  'stem_loop',
  'misc_binding',
  'misc_recomb',
  'operon',
  'source',
] as const

// The dropdown options for a box, given its CURRENT type. A custom/legacy type (e.g.
// loaded from a .seqdesign that used a value not in the standard list) is preserved by
// prepending it, so selecting it stays possible and the value is never silently lost.
export function designTypeOptions(current?: string): string[] {
  const base = DESIGN_TYPE_OPTIONS as readonly string[]
  if (current && !base.includes(current)) return [current, ...base]
  return [...base]
}
