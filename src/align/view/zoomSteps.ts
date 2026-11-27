// The zoom of the alignment panel as arithmetic, apart from the component so it can be checked without a
// browser (zoomSteps.test.ts). Issue #202 (review of the panel, 13.11.2026): the buttons multiplied the
// zoom by 1.25 / 0.8 and clamped at the ends, so zooming in to the limit and back out came down a
// different ladder (800, 640, 512 ... 107 %) and never returned to where it started; and the scroll
// position after a zoom was computed as if the columns began at the left edge of the scroller, which they
// do not (the content has a left padding), so the base under the mouse walked ~2 px per step.

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 8

/** The stops of the zoom buttons. 100 % is where a letter fits its column (letters are drawn from there). */
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6, 8]

const EPS = 1e-6

/** The next stop above (`dir` 1) or below (`dir` -1) the current zoom; the current zoom at either end. */
export function nextZoomStep(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > current + EPS) ?? current
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < current - EPS) return ZOOM_STEPS[i]
  return current
}

/**
 * Ctrl+wheel: a continuous factor per wheel step (deltaY 100 = one notch = x0.8 out, x1.25 in), kept
 * inside the limits. A step that would cross 100 % lands ON it first: that is where the letters appear
 * and disappear, and jumping over it made a single notch switch the look of every row.
 */
export function wheelZoom(current: number, deltaY: number): number {
  const factor = deltaY > 0 ? Math.pow(0.8, deltaY / 100) : Math.pow(1.25, -deltaY / 100)
  let next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor))
  if ((current > 1 + EPS && next < 1) || (current < 1 - EPS && next > 1)) next = 1
  return next
}

/**
 * The scroll position that keeps the column under `anchorX` (px from the left edge of the scroller)
 * under it when the column width is multiplied by `scale`. `padLeft` is the px between the scroller's
 * content edge and column 0: it does not scale, so it is taken out before scaling and put back after.
 */
export function scrollLeftAfterZoom(scrollLeft: number, anchorX: number, padLeft: number, scale: number): number {
  return (scrollLeft + anchorX - padLeft) * scale + padLeft - anchorX
}
