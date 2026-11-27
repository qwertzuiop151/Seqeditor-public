// Which element a mouse-wheel turn belongs to, decided on EVERY wheel event (03.11.2026, on the Sequence View inside "Find PCR primers": scrolling in the
// inner map does not scroll the whole window, unless one pauses briefly and scrolls again; this has to happen live: when the page is meant to go
// up, the page goes up).
//
// The browser keeps one wheel gesture on the element it started on (scroll latching): a view that is scrolled to its end keeps swallowing the turns until the wheel pauses,
// and only the NEXT gesture reaches the page. So the decision cannot be left to the browser; the embedded view asks, for each event, whether it can still move in the
// direction of the turn, and if not, the page is scrolled right there. Pure, so it is tested; the DOM part is in EmbeddedSequenceView.

export interface ScrollBox {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}

/** The tolerance for sub-pixel scroll positions (zoomed displays report fractional scrollTop). */
const EPS = 1

/**
 * True when this scroller cannot move any further in the direction of the turn (deltaY < 0 is up), or has nothing to scroll at all:
 * the turn then belongs to whatever contains it.
 */
export function atScrollEnd(box: ScrollBox, deltaY: number): boolean {
  if (deltaY === 0) return false
  if (box.scrollHeight - box.clientHeight <= EPS) return true
  return deltaY < 0 ? box.scrollTop <= EPS : box.scrollTop + box.clientHeight >= box.scrollHeight - EPS
}

/** A wheel turn in pixels: DOM_DELTA_PIXEL 0, DOM_DELTA_LINE 1 (a line is about 16 px), DOM_DELTA_PAGE 2 (the height of the scroller that receives it). */
export function wheelPixels(e: { deltaY: number; deltaMode: number }, pageHeight: number): number {
  return e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * pageHeight : e.deltaY
}
