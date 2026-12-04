// An element that is brought into view (the row of a junction that its seam on the ring asked for, the section of a PCR check) comes to rest BETWEEN the bars that stay in place at the top and at the bottom of the
// area it scrolls in (toolStickyBar and toolStickyFooter, a project rule), not under them: `scrollIntoView` alone puts its top edge at the edge of the area, where the bar stands (04.12.2026: the whole 24 px title
// line of the row of a junction under the 24 px bar of Custom cloning). The browser does the scrolling; what this checks is what the element is told while it does: its scroll margin is the reach of the bars,
// measured as they stand, and nothing of it stays on the element. What the page shows is measured in the packaged build (dev/harness/ui-review-custom-cloning-reveal-of-a-junction-row-against-the-pinned-bar-packaged-build.mjs).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pinnedReachOf, revealClearOfPinnedBars } from './revealClearOfPinnedBars'

/** A stand-in for an element of the page: a box, its place in the tree, and the two styles the helper reads. */
interface Fake {
  parentElement: Fake | null
  top: number
  bottom: number
  z: number
  position?: string
  overflowY?: string
  clientTop: number
  clientLeft: number
  clientHeight: number
  clientWidth: number
  style: { scrollMarginTop: string; scrollMarginBottom: string }
  scrollIntoView?: (options?: unknown) => void
  getBoundingClientRect: () => { top: number; bottom: number; left: number; width: number; height: number }
  contains: (other: Fake) => boolean
}

function fake(parent: Fake | null, box: { top: number; bottom: number }, init: Partial<Fake> = {}): Fake {
  const self: Fake = {
    parentElement: parent,
    top: box.top,
    bottom: box.bottom,
    z: 0,
    clientTop: 0,
    clientLeft: 0,
    clientHeight: box.bottom - box.top,
    clientWidth: 300,
    style: { scrollMarginTop: '', scrollMarginBottom: '' },
    getBoundingClientRect: () => ({ top: self.top, bottom: self.bottom, left: 10, width: 300, height: self.bottom - self.top }),
    contains: (other) => {
      for (let e: Fake | null = other; e; e = e.parentElement) if (e === self) return true
      return false
    },
    ...init,
  }
  return self
}

/** The page: what covers a point is every box that holds its height, the one with the highest `z` first (the real call returns the stack of the point from the top). */
function page(boxes: Fake[], opts: { withElementsFromPoint?: boolean } = {}) {
  vi.stubGlobal('document', opts.withElementsFromPoint === false ? {} : { elementsFromPoint: (_x: number, y: number) => boxes.filter((b) => b.top <= y && y < b.bottom).sort((a, b) => b.z - a.z) })
  vi.stubGlobal('getComputedStyle', (e: Fake) => ({ position: e.position ?? 'static', overflowY: e.overflowY ?? 'visible' }))
}

afterEach(() => vi.unstubAllGlobals())

/** An area of 400 px at the top of the page with the content in it; `bars` are added by the case. The row is the element to bring into view. */
function area() {
  const scroller = fake(null, { top: 100, bottom: 500 }, { overflowY: 'auto', z: 0 })
  const row = fake(scroller, { top: -80, bottom: 120 }, { z: 1 })
  return { scroller, row }
}

/** What the element is told at the moment of the call. */
function reveal(row: Fake, options?: ScrollIntoViewOptions) {
  const at: { top: string; bottom: string; options: unknown }[] = []
  row.scrollIntoView = (o) => at.push({ top: row.style.scrollMarginTop, bottom: row.style.scrollMarginBottom, options: o })
  revealClearOfPinnedBars(row as unknown as HTMLElement, options)
  return at
}

describe('the element is told the height of the bar at the top of its area', () => {
  it('a bar of 24 px: the margin at the top is 24 px while it scrolls, and the element carries no margin afterwards', () => {
    const { scroller, row } = area()
    const bar = fake(scroller, { top: 100, bottom: 124 }, { position: 'sticky', z: 2 })
    page([scroller, row, bar])
    const at = reveal(row)
    expect(at).toEqual([{ top: '24px', bottom: '0px', options: { block: 'nearest', behavior: 'smooth' } }])
    expect(row.style).toEqual({ scrollMarginTop: '', scrollMarginBottom: '' })
  })

  it('a bar that wraps to two lines is measured at two lines', () => {
    const { scroller, row } = area()
    page([scroller, row, fake(scroller, { top: 100, bottom: 148 }, { position: 'sticky', z: 2 })])
    expect(reveal(row)[0].top).toBe('48px')
  })

  it('what is on top at the edge is the text of the bar, a child of it: the bar is found through it', () => {
    const { scroller, row } = area()
    const bar = fake(scroller, { top: 100, bottom: 124 }, { position: 'sticky', z: 2 })
    const text = fake(bar, { top: 104, bottom: 120 }, { z: 3 })
    // the point 2 px below the top edge is on the bar only: put the text there as well
    text.top = 100
    page([scroller, row, bar, text])
    expect(reveal(row)[0].top).toBe('24px')
  })

  it('no bar in the area: nothing is added to the margin', () => {
    const { scroller, row } = area()
    page([scroller, row])
    expect(reveal(row)[0]).toMatchObject({ top: '0px', bottom: '0px' })
  })

  it('what lies above the area (a menu, another window) is no bar of it, however it is placed', () => {
    const { scroller, row } = area()
    const overlay = fake(null, { top: 90, bottom: 130 }, { position: 'sticky', z: 9 })
    page([scroller, row, overlay])
    expect(reveal(row)[0].top).toBe('0px')
  })
})

describe('the element is told the height of the row that stays at the bottom of its area', () => {
  it('a row of 30 px at the bottom edge: the margin at the bottom is 30 px', () => {
    const { scroller, row } = area()
    const footer = fake(scroller, { top: 470, bottom: 500 }, { position: 'sticky', z: 2 })
    page([scroller, row, footer])
    expect(reveal(row)[0]).toMatchObject({ top: '0px', bottom: '30px' })
  })

  it('both at once', () => {
    const { scroller, row } = area()
    page([scroller, row, fake(scroller, { top: 100, bottom: 124 }, { position: 'sticky', z: 2 }), fake(scroller, { top: 470, bottom: 500 }, { position: 'sticky', z: 2 })])
    expect(reveal(row)[0]).toMatchObject({ top: '24px', bottom: '30px' })
  })

  it('an area with a border and a bar inside it: the reach is counted from the inner edge of the area', () => {
    const { scroller, row } = area()
    scroller.clientTop = 2
    scroller.clientHeight = 396
    page([scroller, row, fake(scroller, { top: 102, bottom: 126 }, { position: 'sticky', z: 2 })])
    expect(pinnedReachOf(scroller as unknown as Element)).toEqual({ top: 24, bottom: 0 })
  })
})

describe('what the element carries is its own again', () => {
  it('the margins it had are put back, and put back when the scroll throws', () => {
    const { scroller, row } = area()
    row.style.scrollMarginTop = '3px'
    row.style.scrollMarginBottom = '5px'
    page([scroller, row, fake(scroller, { top: 100, bottom: 124 }, { position: 'sticky', z: 2 })])
    reveal(row)
    expect(row.style).toEqual({ scrollMarginTop: '3px', scrollMarginBottom: '5px' })
    row.scrollIntoView = () => {
      throw new Error('the browser refused')
    }
    expect(() => revealClearOfPinnedBars(row as unknown as HTMLElement)).toThrow('the browser refused')
    expect(row.style).toEqual({ scrollMarginTop: '3px', scrollMarginBottom: '5px' })
  })

  it('the options of the call are the ones the browser gets (nearest and smooth where none are given)', () => {
    const { scroller, row } = area()
    page([scroller, row])
    expect(reveal(row, { block: 'center', behavior: 'auto' })[0].options).toEqual({ block: 'center', behavior: 'auto' })
  })
})

describe('where nothing can be measured the element is only scrolled', () => {
  it('a page that cannot say what covers a point (the stand-ins of the component tests): scrollIntoView as it was', () => {
    const { scroller, row } = area()
    page([scroller, row], { withElementsFromPoint: false })
    expect(reveal(row)).toEqual([{ top: '', bottom: '', options: { block: 'nearest', behavior: 'smooth' } }])
  })

  it('an element in no area that scrolls: scrollIntoView as it was', () => {
    const row = fake(null, { top: 0, bottom: 10 })
    page([row])
    expect(reveal(row)).toEqual([{ top: '', bottom: '', options: { block: 'nearest', behavior: 'smooth' } }])
  })

  it('an element that has no scrollIntoView (a stand-in): nothing happens', () => {
    const { scroller, row } = area()
    page([scroller, row])
    expect(() => revealClearOfPinnedBars(row as unknown as HTMLElement)).not.toThrow()
  })
})
