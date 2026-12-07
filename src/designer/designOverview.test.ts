// The overview bar of the Designer: the share of each block, which blocks are in view, where the frame stands, how the strip scrolls to a block (07.12.2026).
import { describe, expect, it } from 'vitest'
import {
  MIN_BLOCK_WIDTH_PX,
  MIN_LABEL_WIDTH_PX,
  blockAtFraction,
  blocksInView,
  grabOffsetOf,
  overviewLabelFits,
  overviewSegmentWidths,
  overviewWeight,
  scrollToCenter,
  slotsByShare,
  slotsOfBlocks,
  viewFrame,
  viewportFrame,
} from './designOverview'

const r = (left: number, right: number, top = 0, bottom = 64) => ({ left, right, top, bottom })

describe('overviewWeight', () => {
  it('is the width of the block in the strip, and the narrowest block keeps its minimum', () => {
    expect(overviewWeight(200, 1.5)).toBe(300)
    expect(overviewWeight(5, 1.5)).toBe(MIN_BLOCK_WIDTH_PX)
  })
})

describe('blocksInView', () => {
  const view = r(0, 1000, 0, 100)
  it('names the first and last block that meet the viewport, a block cut at the edge included', () => {
    const rects = [r(-300, -10), r(-50, 200), r(220, 600), r(980, 1400), r(1420, 1500)]
    expect(blocksInView(rects, view)).toEqual({ first: 1, last: 3 })
  })
  it('is null with no block in view', () => {
    expect(blocksInView([r(-300, -10)], view)).toBeNull()
    expect(blocksInView([], view)).toBeNull()
  })
  it('takes the rows of a wrapped strip: a block below the viewport is not in view', () => {
    const rects = [r(0, 400, 0, 64), r(0, 400, 76, 140), r(0, 400, 152, 216)]
    expect(blocksInView(rects, r(0, 1000, 0, 150))).toEqual({ first: 0, last: 1 })
  })
  it('skips a block that is not drawn', () => {
    expect(blocksInView([null, r(10, 50)], view)).toEqual({ first: 1, last: 1 })
  })
})

describe('viewFrame', () => {
  it('stands from the start of the first block in view to the end of the last, as fractions of the bar', () => {
    const f = viewFrame([100, 100, 200, 100], { first: 1, last: 2 })
    expect(f).toEqual({ left: 0.2, width: 0.6 })
  })
  it('is null with nothing in view or no blocks', () => {
    expect(viewFrame([100], null)).toBeNull()
    expect(viewFrame([], { first: 0, last: 0 })).toBeNull()
  })
})

describe('blockAtFraction', () => {
  const weights = [100, 100, 200, 100]
  it('finds the block under a point of the bar and the place in it', () => {
    expect(blockAtFraction(weights, 0)).toEqual({ index: 0, within: 0 })
    expect(blockAtFraction(weights, 0.1)).toEqual({ index: 0, within: 0.5 })
    expect(blockAtFraction(weights, 0.25)).toEqual({ index: 1, within: 0.25 })
    expect(blockAtFraction(weights, 0.5)).toEqual({ index: 2, within: 0.25 })
  })
  it('takes the edges for a point beyond the ends', () => {
    expect(blockAtFraction(weights, -3)).toEqual({ index: 0, within: 0 })
    expect(blockAtFraction(weights, 2)).toEqual({ index: 3, within: 1 })
  })
  it('is the first block for no blocks', () => {
    expect(blockAtFraction([], 0.5)).toEqual({ index: 0, within: 0 })
  })
})

describe('scrollToCenter', () => {
  const client = { width: 1000, height: 200 }
  const max = { left: 3000, top: 0 }
  it('puts the point in the middle of the view', () => {
    expect(scrollToCenter({ x: 1500, y: 100 }, client, max)).toEqual({ left: 1000, top: 0 })
  })
  it('stays within what the strip can scroll', () => {
    expect(scrollToCenter({ x: 100, y: 100 }, client, max)).toEqual({ left: 0, top: 0 })
    expect(scrollToCenter({ x: 5000, y: 100 }, client, max)).toEqual({ left: 3000, top: 0 })
  })
  it('centres on the row too where the strip scrolls down (wrapped)', () => {
    expect(scrollToCenter({ x: 300, y: 600 }, client, { left: 0, top: 900 })).toEqual({ left: 0, top: 500 })
  })
})

describe('the names on the bar (his wish of 07.12.2026: where they fit)', () => {
  it("a segment carries the name of its block from a minimum width on", () => {
    expect(overviewLabelFits(MIN_LABEL_WIDTH_PX - 1)).toBe(false)
    expect(overviewLabelFits(MIN_LABEL_WIDTH_PX)).toBe(true)
  })
  it('the width of each segment is its share of the bar', () => {
    expect(overviewSegmentWidths([100, 100, 200], 800)).toEqual([200, 200, 400])
    expect(overviewSegmentWidths([], 800)).toEqual([])
    expect(overviewSegmentWidths([0, 0], 800)).toEqual([0, 0])
  })
})

describe('the bar as a scale model of a strip that scrolls sideways (his correction of 07.12.2026: a fixed frame that slides)', () => {
  it('viewportFrame has the same width wherever it stands and its left edge is the scroll position as a share of the content', () => {
    const a = viewportFrame(0, 1000, 4000)
    const b = viewportFrame(1500, 1000, 4000)
    const c = viewportFrame(3000, 1000, 4000)
    expect(a).toEqual({ left: 0, width: 0.25 })
    expect(b).toEqual({ left: 0.375, width: 0.25 })
    expect(c).toEqual({ left: 0.75, width: 0.25 })
  })
  it('viewportFrame moves smoothly: one pixel of scroll is one pixel of the content', () => {
    const step = viewportFrame(101, 1000, 4000).left - viewportFrame(100, 1000, 4000).left
    expect(step).toBeCloseTo(1 / 4000, 10)
  })
  it('viewportFrame is the whole bar where nothing scrolls, and stays inside the bar', () => {
    expect(viewportFrame(0, 1000, 1000)).toEqual({ left: 0, width: 1 })
    expect(viewportFrame(0, 1200, 1000)).toEqual({ left: 0, width: 1 })
    expect(viewportFrame(0, 1000, 0)).toEqual({ left: 0, width: 1 })
    expect(viewportFrame(5000, 1000, 4000).left + viewportFrame(5000, 1000, 4000).width).toBeLessThanOrEqual(1)
  })
  it('slotsOfBlocks puts each block where it stands in the strip, the gaps between them left empty, and skips a block that is not drawn', () => {
    const slots = slotsOfBlocks([{ left: 24, width: 200 }, null, { left: 260, width: 100 }], 1000)
    expect(slots[0]).toEqual({ left: 0.024, width: 0.2 })
    expect(slots[1]).toBeNull()
    expect(slots[2]).toEqual({ left: 0.26, width: 0.1 })
    expect(slotsOfBlocks([{ left: 0, width: 10 }], 0)).toEqual([null])
  })
  it('slotsByShare lays the blocks of a wrapped strip one after the other by their shares', () => {
    expect(slotsByShare([100, 100, 200])).toEqual([
      { left: 0, width: 0.25 },
      { left: 0.25, width: 0.25 },
      { left: 0.5, width: 0.5 },
    ])
    expect(slotsByShare([])).toEqual([])
  })
  it('grabOffsetOf: a press inside the frame takes hold of it where it is, a press outside is no grab', () => {
    const frame = { left: 0.2, width: 0.3 }
    expect(grabOffsetOf(frame, 0.35)).toBeCloseTo(0, 10)
    expect(grabOffsetOf(frame, 0.25)).toBeCloseTo(-0.1, 10)
    expect(grabOffsetOf(frame, 0.45)).toBeCloseTo(0.1, 10)
    expect(grabOffsetOf(frame, 0.1)).toBeNull()
    expect(grabOffsetOf(frame, 0.6)).toBeNull()
    expect(grabOffsetOf(null, 0.3)).toBeNull()
  })
  it("centring the view on a point of the bar puts the frame's middle exactly there", () => {
    const sw = 6380
    const cw = 2195
    for (const f of [0.3, 0.5, 0.7]) {
      const left = scrollToCenter({ x: f * sw, y: 0 }, { width: cw, height: 100 }, { left: sw - cw, top: 0 }).left
      const frame = viewportFrame(left, cw, sw)
      expect(frame.left + frame.width / 2).toBeCloseTo(f, 3)
    }
  })
})
