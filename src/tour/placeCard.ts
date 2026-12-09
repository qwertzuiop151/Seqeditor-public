// Where the card of a tour step stands relative to the element it points at: under it where there is room, else over it, else beside it, else in the
// middle of the window. Pure (rects in, numbers out), so it is tested without a window. All numbers are CSS pixels of the viewport.

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export type CardSide = 'below' | 'above' | 'right' | 'left' | 'center'

export interface CardPlacement {
  left: number
  top: number
  side: CardSide
  /** Where the pointer of the card stands, measured from the card's left edge (only for `below` and `above`). */
  arrowX: number
}

/**
 * The path of the dimming layer: the whole window with a rounded hole over `box` (grown by `pad`), for `clip-path: path(evenodd, ...)`. A layer clipped like this
 * replaces a giant `box-shadow` around the hole, which left a stray line of the hole's outline on the last pixel row of the window when the hole lay at its top edge.
 * Whole pixels, and the same commands for every box, so that CSS can animate from one path to the next.
 */
export function holePath(view: { w: number; h: number }, box: Box, pad = 6, radius = 6): string {
  const x = Math.round(box.x - pad)
  const y = Math.round(box.y - pad)
  const w = Math.round(box.w + 2 * pad)
  const h = Math.round(box.h + 2 * pad)
  const r = Math.min(radius, Math.floor(w / 2), Math.floor(h / 2))
  const W = Math.round(view.w)
  const H = Math.round(view.h)
  return (
    `M0 0H${W}V${H}H0Z` +
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
    `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  )
}

const MARGIN = 12
const GAP = 16

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

export function placeCard(anchor: Box, card: { w: number; h: number }, view: { w: number; h: number }): CardPlacement {
  const centreX = anchor.x + anchor.w / 2
  const horizontal = clamp(centreX - card.w / 2, MARGIN, view.w - card.w - MARGIN)
  const arrowX = clamp(centreX - horizontal, 22, card.w - 22)

  const below = anchor.y + anchor.h + GAP
  if (below + card.h <= view.h - MARGIN) return { left: horizontal, top: below, side: 'below', arrowX }

  const above = anchor.y - GAP - card.h
  if (above >= MARGIN) return { left: horizontal, top: above, side: 'above', arrowX }

  const centreY = anchor.y + anchor.h / 2
  const vertical = clamp(centreY - card.h / 2, MARGIN, view.h - card.h - MARGIN)
  const right = anchor.x + anchor.w + GAP
  if (right + card.w <= view.w - MARGIN) return { left: right, top: vertical, side: 'right', arrowX: 0 }
  const left = anchor.x - GAP - card.w
  if (left >= MARGIN) return { left, top: vertical, side: 'left', arrowX: 0 }

  return { left: clamp((view.w - card.w) / 2, MARGIN, view.w), top: clamp((view.h - card.h) / 2, MARGIN, view.h), side: 'center', arrowX: 0 }
}
