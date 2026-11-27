// Tests for the resize scroll-anchor maths: the base position must survive a re-wrap, which is
// the whole point (pixel offsets do not — that is the bug this fixes).
import { describe, it, expect } from 'vitest'
import { bpsPerRowFor, rowForBp, bpForRow, ROW_MARGIN_WIDTH } from './scrollAnchorModel'

describe('bpsPerRowFor (mirrors OVE getBpsPerRow)', () => {
  it('is (width - margin) / charWidth, floored', () => {
    expect(bpsPerRowFor(1000, 10)).toBe(Math.floor((1000 - ROW_MARGIN_WIDTH) / 10))
    expect(bpsPerRowFor(450, 13)).toBe(Math.floor((450 - 50) / 13))
  })

  it('grows when the window gets wider — the reason the anchor is needed', () => {
    expect(bpsPerRowFor(1600, 10)).toBeGreaterThan(bpsPerRowFor(800, 10))
  })

  it('never returns 0 or NaN, however hostile the input', () => {
    expect(bpsPerRowFor(10, 13)).toBe(1) // narrower than the margin
    expect(bpsPerRowFor(NaN, 13)).toBe(1)
    expect(bpsPerRowFor(800, 0)).toBe(1)
    expect(bpsPerRowFor(800, -5)).toBe(1)
  })
})

describe('row ↔ bp conversion', () => {
  it('round-trips a base to its row and back to the row start', () => {
    const per = bpsPerRowFor(1000, 10) // 95
    expect(rowForBp(0, per)).toBe(0)
    expect(rowForBp(per - 1, per)).toBe(0)
    expect(rowForBp(per, per)).toBe(1)
    expect(bpForRow(rowForBp(300, per), per)).toBeLessThanOrEqual(300)
  })

  it('clamps to non-negative', () => {
    expect(rowForBp(-5, 95)).toBe(0)
    expect(bpForRow(-2, 95)).toBe(0)
    expect(rowForBp(100, 0)).toBe(0)
  })
})

describe('the anchor actually preserves the reading position across a resize', () => {
  // The regression this guards: keeping the PIXEL offset shows a different base after a re-wrap,
  // whereas keeping the BASE shows (nearly) the same place.
  const charWidth = 10
  const narrow = bpsPerRowFor(800, charWidth) // 75 bp/row
  const wide = bpsPerRowFor(1600, charWidth) // 155 bp/row
  const rowHeight = 20

  it('a base stays put, while a fixed pixel offset would drift far away', () => {
    const bp = 3000
    const rowNarrow = rowForBp(bp, narrow)
    const scrollNarrow = rowNarrow * rowHeight

    // Anchored on the base: recompute the row for the new width.
    const bpAfterAnchored = bpForRow(rowForBp(bp, wide), wide)
    expect(Math.abs(bpAfterAnchored - bp)).toBeLessThan(wide) // within one row

    // Naive: keep the same scrollTop → same row index → a completely different base.
    const bpAfterNaive = bpForRow(Math.floor(scrollNarrow / rowHeight), wide)
    expect(Math.abs(bpAfterNaive - bp)).toBeGreaterThan(wide * 5)
  })

  it('holds across a range of positions and widths', () => {
    for (const bp of [0, 137, 2500, 9999]) {
      for (const width of [600, 900, 1200, 1920]) {
        const per = bpsPerRowFor(width, charWidth)
        const back = bpForRow(rowForBp(bp, per), per)
        expect(back).toBeLessThanOrEqual(bp)
        expect(bp - back).toBeLessThan(per) // always within the anchored row
      }
    }
  })
})
