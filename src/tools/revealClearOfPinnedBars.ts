// Brings an element into view in the area it scrolls in, as `scrollIntoView` does, but clear of the bars that stay at the top and at the bottom of that area (`toolStickyBar` and `toolStickyFooter`,
// toolWindowStyles.ts, a project rule). The browser does not know that such a bar covers the first rows of its scrollport, so an element that comes in from above lands under the bar, its whole title line
// included (04.12.2026: the row of a junction in Custom cloning, 24 of 24 px under the 24 px bar). ONE definition for every window that reveals an element: a call of `scrollIntoView` in the
// app goes through here (noCallOfScrollIntoViewOutsideRevealClearOfPinnedBars.test.ts). The bars are measured as they stand, by what covers the top and the bottom edge of the area, so a bar that wraps to
// two lines is measured at two.

/** The element that stays in place while `scroller` scrolls (position sticky) and is on top at the point (x, y) of the page, as far as it stands inside `scroller`; null where there is none. */
function pinnedAt(scroller: Element, x: number, y: number): Element | null {
  for (const hit of document.elementsFromPoint(x, y)) {
    // what lies above the area (a menu, another window) is not a bar of it
    if (hit === scroller || !scroller.contains(hit)) continue
    for (let e: Element | null = hit; e && e !== scroller; e = e.parentElement) if (getComputedStyle(e).position === 'sticky') return e
  }
  return null
}

/** The area `el` scrolls in: its nearest ancestor that scrolls on its own. */
function scrollerOf(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY
    if (overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay') return p
  }
  return null
}

/** How far the bars at the top and at the bottom of `scroller` reach into its visible part, in px (0 where nothing stays in place there). */
export function pinnedReachOf(scroller: Element): { top: number; bottom: number } {
  const box = scroller.getBoundingClientRect()
  const top = box.top + scroller.clientTop
  const bottom = top + scroller.clientHeight
  const x = box.left + scroller.clientLeft + Math.min(16, scroller.clientWidth / 2)
  const upper = pinnedAt(scroller, x, top + 2)
  const lower = pinnedAt(scroller, x, bottom - 2)
  return {
    top: upper ? Math.max(0, upper.getBoundingClientRect().bottom - top) : 0,
    bottom: lower ? Math.max(0, bottom - lower.getBoundingClientRect().top) : 0,
  }
}

/** Whether the page can be asked what covers a point (a browser; the stand-ins of the component tests cannot). */
const canMeasure = (): boolean => typeof document !== 'undefined' && typeof document.elementsFromPoint === 'function' && typeof getComputedStyle === 'function'

/**
 * `el.scrollIntoView(options)` with the margin of the element set to the reach of the bars of its area for the moment of the call, so that it comes to rest between them. The margin is read when the call
 * computes where to scroll to, and is put back at once (the smooth scroll that follows does not read it again), so the element carries no style of its own afterwards.
 */
export function revealClearOfPinnedBars(el: HTMLElement, options: ScrollIntoViewOptions = { block: 'nearest', behavior: 'smooth' }): void {
  if (typeof el.scrollIntoView !== 'function') return
  const scroller = canMeasure() && el.style ? scrollerOf(el) : null
  if (!scroller) {
    el.scrollIntoView(options)
    return
  }
  const { top, bottom } = pinnedReachOf(scroller)
  const was = { top: el.style.scrollMarginTop, bottom: el.style.scrollMarginBottom }
  el.style.scrollMarginTop = `${top}px`
  el.style.scrollMarginBottom = `${bottom}px`
  try {
    el.scrollIntoView(options)
  } finally {
    el.style.scrollMarginTop = was.top
    el.style.scrollMarginBottom = was.bottom
  }
}
