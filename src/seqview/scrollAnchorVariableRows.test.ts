// Restoring the reading position without a selection brings the remembered base back into view although the rows of OVE's row view have
// different heights (whole-app review packet 3, seqview-and-editor-11/12: scrollTop was row index times the FIRST rendered row's height).
//
// The real installReadingAnchor runs against a stand-in row view: a virtualised list that renders the rows near the viewport, with
// per-row heights and a clamped scrollTop, as the browser does.
import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('../ove/selectors', () => ({ getSlice: () => ({ charWidth: 10, selectionLayer: { start: -1, end: -1 }, caretPosition: 5 }) }))
vi.mock('../map/selection', () => ({ setMapSelection: () => {} }))
vi.mock('./fontSize', () => ({ effectiveCharWidth: () => 10 }))

const { installReadingAnchor } = await import('./scrollAnchor')

const queue: (() => void)[] = []
beforeEach(() => {
  queue.length = 0
  const g = globalThis as unknown as Record<string, unknown>
  g.requestAnimationFrame = (f: () => void) => (queue.push(f), queue.length)
  g.cancelAnimationFrame = () => {}
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void) => (queue.push(f), 0)) as never)
})

const VIEW_H = 400
function rowView(heights: number[]) {
  const offs = [0]
  for (const h of heights) offs.push(offs[offs.length - 1] + h)
  let scroll = 0
  const rows = () => {
    const out: unknown[] = []
    for (let r = 0; r < heights.length; r++) {
      const top = offs[r] - scroll
      const bottom = top + heights[r]
      if (bottom > -200 && top < VIEW_H + 200)
        out.push({ getAttribute: () => String(r), getBoundingClientRect: () => ({ top, bottom, height: heights[r] }) })
    }
    return out
  }
  const rv = {
    clientWidth: 50 + 100 * 10, // 100 bp per row
    get scrollTop() {
      return scroll
    },
    set scrollTop(v: number) {
      scroll = Math.min(Math.max(0, v), offs[heights.length] - VIEW_H)
    },
    getBoundingClientRect: () => ({ top: 0, height: VIEW_H, bottom: VIEW_H }),
    querySelectorAll: () => rows(),
    querySelector: () => rows()[0] ?? null,
  }
  return { rv, offs }
}

function restoreLandsOn(heights: number[], target: number) {
  const { rv, offs } = rowView(heights)
  const root = { querySelector: () => rv, addEventListener() {}, removeEventListener() {} }
  rv.scrollTop = offs[target] + heights[target] / 2 - VIEW_H / 2 // the reader looks at row `target`
  const anchor = installReadingAnchor('ed', root as unknown as HTMLElement)
  rv.scrollTop = 0 // after the re-wrap the list sits elsewhere
  anchor.restore()
  while (queue.length) queue.shift()!()
  const top = rv.scrollTop
  return offs[target] < top + VIEW_H && offs[target + 1] > top
}

describe('reading anchor restore', () => {
  it('uniform rows', () => expect(restoreLandsOn(Array.from({ length: 300 }, () => 60), 150)).toBe(true))
  it('every fifth row taller', () => expect(restoreLandsOn(Array.from({ length: 300 }, (_, r) => (r % 5 === 0 ? 140 : 60)), 150)).toBe(true))
  it('tall rows at the start, short rows after them', () =>
    expect(restoreLandsOn(Array.from({ length: 300 }, (_, r) => (r < 30 ? 200 : 50)), 150)).toBe(true))
  it('random heights over a long construct', () => {
    let s = 3
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const heights = Array.from({ length: 2000 }, () => 40 + Math.floor(rnd() * 160))
    for (const t of [10, 400, 1234, 1990]) expect(restoreLandsOn(heights, t), `row ${t}`).toBe(true)
  })
})
