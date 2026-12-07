// FB-18 Designer — pure model helpers. NO React, NO DOM, NO store: every function
// takes a Design and returns a NEW Design (immutable), so all of it is unit-testable
// under vitest `environment: 'node'` (there is no DOM to render the component in).
//
// The drag/insert/resize/reorder MATH lives here on purpose — the component stays a
// thin view that calls these. `reorderBox` drives the drag-reorder UI shipped in FB-23
// (DesignEditor.tsx:193).

import { DESIGN_VERSION, type BlockPart, type Design, type DesignBox } from './designTypes'
import { blockSequenceTooltip } from './blockPart'
import { clamp } from '../util/num'
import { makeIdFactory } from '../util/id'

// A box's minimum length in abstract units — small enough to be a thin marker, large
// enough to stay grabbable/visible. Default length for a freshly inserted box.
export const MIN_BOX_LENGTH = 20
export const DEFAULT_BOX_LENGTH = 120

// Default view scale: abstract units → pixels. Kept here (not hard-coded in the
// component) so it is shared and a future zoom just varies this number.
export const DEFAULT_PX_PER_UNIT = 1.5

// The block palette: a new block takes one of these when it is created (colorForNewBlock). Muted,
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

/**
 * The colour a block gets WHEN IT IS CREATED at insertion index `index` (0..n, before the insert). It is stored on the block,
 * so moving or inserting blocks never recolours it: a block without a stored colour used to take the palette colour of its
 * POSITION, and inserting a block before "Prrn promoter" turned it from blue to amber (Designer review 29.11.2026, B3).
 * The pick: the palette colour least used in the design that differs from both neighbours; ties go by palette order.
 */
export function colorForNewBlock(design: Design, index: number): string {
  const shown = design.boxes.map((b, i) => (b.color ?? colorForIndex(i)).toLowerCase())
  const neighbours = new Set([shown[index - 1], shown[index]].filter((c): c is string => c !== undefined))
  let best: string = PALETTE[0]
  let bestUses = Infinity
  for (const c of PALETTE) {
    if (neighbours.has(c.toLowerCase())) continue
    const uses = shown.filter((s) => s === c.toLowerCase()).length
    if (uses < bestUses) {
      best = c
      bestUses = uses
    }
  }
  return best
}

// Monotonic id source. Ids only need to be unique within a session (they are opaque
// keys, not persisted-order); a counter keeps them stable and collision-free without
// pulling in Date.now()/Math.random().
export const newBoxId = makeIdFactory('box')

/**
 * The default name of the n-th block (1-based): "Block 1", "Block 2", ... It matches the word of every control that acts on it
 * ("Add block", "Delete block"); the default used to be "New element" (Designer review 29.11.2026, finding 9). Also the name a block
 * read from a file without one gets, and the label an unnamed block is exported with.
 */
export function blockName(n: number): string {
  return `Block ${n}`
}

/** The name the first block of a new design is created with. */
export const NEW_BLOCK_NAME = blockName(1)

/** The name for a block added to `design`: "Block <count + 1>", or the next number no block of the design uses yet. */
export function nextBlockName(design: Design): string {
  const used = new Set(design.boxes.map((b) => b.name))
  let n = design.boxes.length + 1
  while (used.has(blockName(n))) n++
  return blockName(n)
}

// Build a box with sensible defaults; `overrides` win (including an explicit id, e.g.
// when loading a saved design).
export function makeBox(overrides: Partial<DesignBox> = {}): DesignBox {
  return {
    id: newBoxId(),
    name: NEW_BLOCK_NAME,
    length: DEFAULT_BOX_LENGTH,
    direction: 'none',
    ...overrides,
  }
}

// A brand-new design starts with exactly ONE named box (per the user requirement).
/** The title a design has until it is named; it names nothing (Custom cloning does not take it over as the name of a product). */
export const UNTITLED_DESIGN = 'Untitled design'

/** `annotateBlocks`: the setting "Annotate blocks" the design starts with (on where nothing is said; see rememberedAnnotateBlocks.ts for the one the app remembers). */
export function createEmptyDesign(title = UNTITLED_DESIGN, annotateBlocks = true): Design {
  return { designVersion: DESIGN_VERSION, title, boxes: [makeBox({ color: PALETTE[0] })], ...(annotateBlocks ? {} : { annotateBlocks: false }) }
}

/**
 * True while the design is still as a new design starts (its one block untouched) or has no block at all. In that state the
 * next step is to add blocks, so "Add block" is the window's blue button; once a block is named, typed, resized,
 * coloured or added, the blue moves on (Designer review 29.11.2026, findings 1 and 5).
 */
export function isFreshDesign(design: Design): boolean {
  if (design.boxes.length === 0) return true
  if (design.boxes.length > 1) return false
  const b = design.boxes[0]
  return (
    b.name === NEW_BLOCK_NAME &&
    b.length === DEFAULT_BOX_LENGTH &&
    (b.direction ?? 'none') === 'none' &&
    !b.type &&
    !b.note &&
    !b.part &&
    (b.color ?? PALETTE[0]).toLowerCase() === PALETTE[0].toLowerCase()
  )
}

/**
 * The tooltip of a block on the track: its name, then how it is handled. Moving, renaming and resizing had no cue but the cursor
 * (Designer review 29.11.2026, finding 4). The undo keys stand here too (finding 2): there are no Undo and Redo buttons, the
 * user's decisions of 15.07.2026 (FB-21: not inside the Designer window) and 19.11.2026 (Undo and Redo left the top bar), so the
 * keys are named where the pointer already is. The note follows the name (finding 12): it is exported as /note and was otherwise
 * shown nowhere on the track.
 */
export const UNDO_KEYS_HINT = 'Ctrl+Z: undo; Ctrl+Y: redo.'
/** The tooltip line of a block that waits for a sequence from another window (issue #219). */
export const WAITING_TOOLTIP = 'Waiting for a sequence from another window. Escape cancels.'
export function blockTooltip(box: DesignBox, waiting = false): string {
  const note = box.note?.trim()
  // the real length stands only here: the width of a block stays relative (issue #219, whether it is shown is open)
  const sequence = box.part ? [blockSequenceTooltip(box.part)] : []
  return [box.name, ...(note ? [note] : []), ...sequence, ...(waiting ? [WAITING_TOOLTIP] : []), 'Drag to move; double-click to rename.', UNDO_KEYS_HINT].join('\n')
}

/** The tooltip of a block's right-edge strip. */
export const RESIZE_TOOLTIP = 'Drag to change the length'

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

/**
 * The INSERTION index (0..n) under a pointer at (x, y) where the blocks may stand in SEVERAL ROWS (the strip wrapped, 07.12.2026): the row is the one the pointer is in (the nearest one above or below
 * it where it is between two), and in it the rule of `dropIndexForRects`, the end of the row counting as the gap after its last block. A row is a run of blocks whose tops differ by less than half a
 * block height. With one row it answers exactly as `dropIndexForRects` does, whatever y is.
 */
export function dropIndexForRows(rects: { left: number; right: number; top: number; bottom: number }[], x: number, y: number): number {
  if (!rects.length) return 0
  const rows: number[][] = []
  rects.forEach((r, i) => {
    const row = rows[rows.length - 1]
    if (row && Math.abs(r.top - rects[row[0]].top) < (r.bottom - r.top) / 2) row.push(i)
    else rows.push([i])
  })
  // the row whose band holds y, else the nearest band
  let best = 0
  let bestDistance = Infinity
  rows.forEach((row, n) => {
    const top = Math.min(...row.map((i) => rects[i].top))
    const bottom = Math.max(...row.map((i) => rects[i].bottom))
    const distance = y < top ? top - y : y > bottom ? y - bottom : 0
    if (distance < bestDistance) {
      bestDistance = distance
      best = n
    }
  })
  const row = rows[best]
  for (const i of row) if (x < (rects[i].left + rects[i].right) / 2) return i
  return row[row.length - 1] + 1
}

// --- immutable box operations (each returns a new Design) ---

function mapBox(design: Design, id: string, fn: (b: DesignBox) => DesignBox): Design {
  // A block that is no longer there (removed by an undo while its name was being typed) changes
  // nothing, and says so by returning the SAME design: the caller then has no edit to record.
  if (!design.boxes.some((b) => b.id === id)) return design
  return { ...design, boxes: design.boxes.map((b) => (b.id === id ? fn(b) : b)) }
}

// Insert `box` at `index` (clamped to 0..length, so both ends and between any pair
// are valid). Defaults to a fresh box when none is supplied. A block arrives with its own colour
// (colorForNewBlock) unless it brings one.
export function insertBox(design: Design, index: number, box?: DesignBox): Design {
  const i = clamp(index, 0, design.boxes.length)
  const base = box ?? makeBox({ name: nextBlockName(design) })
  const added = base.color ? base : { ...base, color: colorForNewBlock(design, i) }
  return { ...design, boxes: [...design.boxes.slice(0, i), added, ...design.boxes.slice(i)] }
}

export function removeBox(design: Design, id: string): Design {
  return { ...design, boxes: design.boxes.filter((b) => b.id !== id) }
}

export function resizeBox(design: Design, id: string, length: number): Design {
  return mapBox(design, id, (b) => ({ ...b, length: clampLength(length) }))
}

/**
 * The name a block takes from a name field, or null when the field holds no name (empty or only spaces): then the block keeps
 * the name it had. One rule for both name fields; the in-block rename always refused an empty name, the edit row left a
 * nameless block that exported as "Box 2" (Designer review 29.11.2026, B5).
 */
export function committableName(value: string): string | null {
  return value.trim() ? value : null
}

export function renameBox(design: Design, id: string, name: string): Design {
  // The name it already has is no rename: Enter on a block that starts in rename mode keeps the default, and must
  // not leave an undo step that changes nothing.
  if (design.boxes.find((b) => b.id === id)?.name === name) return design
  return mapBox(design, id, (b) => ({ ...b, name }))
}

// Patch arbitrary box fields (colour, note, type, direction). The id is never
// changed even if the patch tries to.
export function updateBox(design: Design, id: string, patch: Partial<DesignBox>): Design {
  return mapBox(design, id, (b) => ({ ...b, ...patch, id: b.id }))
}

/**
 * The block holds `part` as its sequence (a sequence it held before is replaced). The block keeps its own name, width, colour and orientation. A block that held no sequence takes the setting of the design
 * ("Annotate blocks" off: it is not written as a feature named after it); a block that held one keeps its own switch.
 */
export function fillBox(design: Design, id: string, part: BlockPart): Design {
  return mapBox(design, id, (b) => ({ ...b, part, ...(!b.part && design.annotateBlocks === false ? { unmarked: true } : {}) }))
}

/**
 * The button "Annotate blocks": every block that holds a sequence is written as a feature named after it (`on`) or not, and so is every block filled later. The same design back where nothing would change
 * (no edit to record). A block without a sequence carries no switch (it is a placeholder: its feature is written as it always was).
 */
export function setAnnotateAllBlocks(design: Design, on: boolean): Design {
  const boxes = design.boxes.map((b) => {
    if (!b.part || !!b.unmarked === !on) return b
    const { unmarked: _was, ...rest } = b
    return on ? rest : { ...rest, unmarked: true }
  })
  const unchanged = boxes.every((b, i) => b === design.boxes[i]) && (design.annotateBlocks !== false) === on
  if (unchanged) return design
  const { annotateBlocks: _setting, ...rest } = design
  return { ...rest, boxes, ...(on ? {} : { annotateBlocks: false }) }
}

/** The switch of every block that holds a sequence, in design order (true = not written as a feature named after it): what the state of the button "Annotate blocks" is made from. */
export const unmarkedFlagsOfBlocks = (design: Design): boolean[] => design.boxes.filter((b) => b.part).map((b) => !!b.unmarked)

/** The block holds no sequence any more. A block that held none is the same design back (no edit to record). */
export function clearBoxPart(design: Design, id: string): Design {
  if (!design.boxes.find((b) => b.id === id)?.part) return design
  return mapBox(design, id, ({ part: _part, unmarked: _unmarked, ...rest }) => rest)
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
