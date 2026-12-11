// The overview bar of the Designer (07.12.2026: designs with many blocks do not fit on one screen; his choice of the variants shown was "wrap the blocks into rows" and "an overview bar above the
// blocks", each a switch, the overview bar on by default). The bar shows ALL blocks to scale in one thin row, the frame marks which of them are in view, and a click goes to a block. This file is the pure part:
// what each block's share of the bar is, which blocks are in view, and where the frame stands.
import { DEFAULT_PX_PER_UNIT } from './designModel'

/** The narrowest a block is drawn in the strip (px); the bar gives a block the same relative share, so the bar and the strip agree. */
export const MIN_BLOCK_WIDTH_PX = 28

/** The share of the bar of a block of `length` abstract units: its width in the strip (the narrowest block is drawn MIN_BLOCK_WIDTH_PX wide), in px. */
export function overviewWeight(length: number, pxPerUnit: number = DEFAULT_PX_PER_UNIT): number {
  return Math.max(MIN_BLOCK_WIDTH_PX, length * pxPerUnit)
}

interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * The first and last block (indices) that are in view: those whose rectangle meets the rectangle of the viewport (the scrolling strip), even by a part. A block that is cut off at the edge counts.
 * Null where no block is in view (no blocks, or all scrolled out of it). `rects[i]` is the rectangle of block i, or null where the block is not drawn.
 */
export function blocksInView(rects: (Rect | null)[], view: Rect): { first: number; last: number } | null {
  let first = -1
  let last = -1
  rects.forEach((r, i) => {
    if (!r) return
    const meets = r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom
    if (!meets) return
    if (first < 0) first = i
    last = i
  })
  return first < 0 ? null : { first, last }
}

/** The narrowest a segment of the bar may be (px) to carry its block's name: a narrower one shows the name in its tooltip only (his wish of 07.12.2026: names on the bar where they fit). */
export const MIN_LABEL_WIDTH_PX = 44

/** Whether a segment `widthPx` wide carries the name of its block. */
export const overviewLabelFits = (widthPx: number): boolean => widthPx >= MIN_LABEL_WIDTH_PX

/**
 * Whether the overview bar is needed (issue #247: hide it while every block fits on one line).
 * Without wrap: only when the strip scrolls sideways (`scrollWidth > clientWidth + 1`).
 * With wrap: only when blocks sit on more than one row (`maxTop - minTop > 4`) or the strip scrolls vertically.
 */
export function overviewNeeded(args: { wrap: boolean; clientWidth: number; scrollWidth: number; clientHeight: number; scrollHeight: number; rects: (Rect | null)[] }): boolean {
  if (!args.wrap) return args.scrollWidth > args.clientWidth + 1
  let minTop = Infinity
  let maxTop = -Infinity
  for (const r of args.rects) {
    if (!r) continue
    if (r.top < minTop) minTop = r.top
    if (r.top > maxTop) maxTop = r.top
  }
  if (minTop < Infinity && maxTop - minTop > 4) return true
  return args.scrollHeight > args.clientHeight + 1
}

/** The width (px) of each segment of a bar `barWidthPx` wide, from the shares of the blocks. */
export function overviewSegmentWidths(weights: number[], barWidthPx: number): number[] {
  const total = weights.reduce((a, w) => a + w, 0)
  return total > 0 ? weights.map((w) => (w / total) * barWidthPx) : weights.map(() => 0)
}

/** Where the frame stands on the bar, as fractions (0..1) of its width: from the start of block `first` to the end of block `last`. */
export function viewFrame(weights: number[], range: { first: number; last: number } | null): { left: number; width: number } | null {
  if (!range || !weights.length) return null
  const total = weights.reduce((a, w) => a + w, 0)
  if (total <= 0) return null
  const before = weights.slice(0, range.first).reduce((a, w) => a + w, 0)
  const inside = weights.slice(range.first, range.last + 1).reduce((a, w) => a + w, 0)
  return { left: before / total, width: inside / total }
}

// ---- the bar in the strip's own coordinates (the strip that scrolls sideways; his correction of 07.12.2026: the frame is a FIXED frame that slides, not a frame that jumps from block to block)

/** Where a block stands on the bar, as fractions (0..1) of its width. */
export interface BarSlot {
  left: number
  width: number
}

/**
 * The bar as a scale model of the strip that scrolls sideways: each block stands where it really stands in the strip's scrollable width (`scrollWidth`), so the handles between the blocks, the padding and the
 * button after the last block are on the bar as they are in the strip, and a position on the bar is a position in the strip by one factor. `blocks[i]` is the left edge (from the left of the scrollable
 * content) and width of block i in px, or null where the block is not drawn.
 */
export function slotsOfBlocks(blocks: ({ left: number; width: number } | null)[], scrollWidth: number): (BarSlot | null)[] {
  return blocks.map((b) => (b && scrollWidth > 0 ? { left: b.left / scrollWidth, width: b.width / scrollWidth } : null))
}

/** The bar for a strip in rows (wrapped): the blocks one after the other by their shares, no gaps. */
export function slotsByShare(weights: number[]): BarSlot[] {
  const total = weights.reduce((a, w) => a + w, 0)
  let from = 0
  return weights.map((w) => {
    const slot = { left: total > 0 ? from / total : 0, width: total > 0 ? w / total : 0 }
    from += w
    return slot
  })
}

/**
 * The frame of the view on the bar of a strip that scrolls sideways: its width is the share of the content that is in view and stays the same wherever it stands, its left edge is the scroll position
 * as a share of the content. Like a scrollbar, a frame that slides (never one that jumps from block to block).
 */
export function viewportFrame(scrollLeft: number, clientWidth: number, scrollWidth: number): BarSlot {
  if (!(scrollWidth > 0)) return { left: 0, width: 1 }
  const width = Math.min(1, clientWidth / scrollWidth)
  return { left: Math.max(0, Math.min(1 - width, scrollLeft / scrollWidth)), width }
}

/**
 * Where the pointer took hold of the frame, as the distance (a fraction of the bar) from the middle of the frame: a press INSIDE the frame takes hold of it where it is, so that the frame does not jump and
 * dragging moves it by the pointer's travel. Null for a press outside the frame (the view is then put over that spot) or with no frame.
 */
export function grabOffsetOf(frame: BarSlot | null, fraction: number): number | null {
  if (!frame || fraction < frame.left || fraction > frame.left + frame.width) return null
  return fraction - (frame.left + frame.width / 2)
}

/**
 * The block under a point of the bar and where in it: `fraction` (0..1) is the position along the bar, the blocks have their shares `weights`. `within` (0..1) is the position inside that block.
 * A fraction beyond the ends gives the first or the last block's edge.
 */
export function blockAtFraction(weights: number[], fraction: number): { index: number; within: number } {
  if (!weights.length) return { index: 0, within: 0 }
  const total = weights.reduce((a, w) => a + w, 0)
  const at = Math.max(0, Math.min(1, fraction)) * total
  let from = 0
  for (let i = 0; i < weights.length; i++) {
    const to = from + weights[i]
    if (at < to || i === weights.length - 1) return { index: i, within: weights[i] > 0 ? Math.max(0, Math.min(1, (at - from) / weights[i])) : 0 }
    from = to
  }
  return { index: weights.length - 1, within: 1 }
}

/**
 * The scroll position (left, top) of the strip that puts the point `at` (in the coordinates of the strip's CONTENT) in the middle of what is in view, kept within what the strip can scroll
 * (`max`). A click or a drag on the overview bar puts the view over the spot (his wish of 07.12.2026: the click centres the view).
 */
export function scrollToCenter(at: { x: number; y: number }, client: { width: number; height: number }, max: { left: number; top: number }): { left: number; top: number } {
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, Math.round(v)))
  return { left: clamp(at.x - client.width / 2, max.left), top: clamp(at.y - client.height / 2, max.top) }
}
