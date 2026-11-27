// The alignment ruler draws the visible window only, and the column window follows the scroller's
// width (whole-app review 22.11.2026: 363,788 ruler elements for a 364 kb genome at 600 %; rows blank
// beyond the old window after the document window was made wider).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { columnWindow, rulerStep, rulerTicks, VIEW_OVERSCAN_COLS } from './alignment-utils'

const CHUNK = 64

describe('ruler ticks', () => {
  // a gapless alignment of a genome: column i stands at construct position i + 1
  const genome = Array.from({ length: 363_789 }, (_, i) => i + 1)

  it('are made for the view window, not for the whole genome', () => {
    for (const chPx of [7.15, 28.6, 57.2]) {
      const step = rulerStep(chPx)
      const win = columnWindow(100_000 * chPx, 2194, chPx, CHUNK)
      const ticks = rulerTicks(genome, step, win.start, win.end)
      expect(ticks.length).toBeGreaterThan(0)
      expect(ticks.length).toBeLessThan(300) // the whole genome: 36,378 at 100 %, 181,894 at 800 %
      expect(ticks.every((t) => t.col >= win.start && t.col <= win.end && t.refPos % step === 0)).toBe(true)
    }
  })

  it('every tick of the window is there, also beside a gap column (control)', () => {
    // construct positions 1..5, a gap column (0), then 6..12
    const cols = [1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 11, 12]
    expect(rulerTicks(cols, 5, 0, cols.length - 1)).toEqual([{ col: 4, refPos: 5 }, { col: 10, refPos: 10 }])
    expect(rulerTicks(cols, 5, 5, 9)).toEqual([])
    expect(rulerTicks(cols, 5, -10, 1000)).toHaveLength(2) // a window past either end is cut to the alignment
  })
})

describe('the column window', () => {
  it('grows with the scroller: widening 900 px to 1900 px at the same scroll position', () => {
    const narrow = columnWindow(3000, 900, 7.15, CHUNK)
    const wide = columnWindow(3000, 1900, 7.15, CHUNK)
    const lastVisibleCol = Math.floor((3000 + 1900) / 7.15)
    expect(narrow.end).toBeLessThan(lastVisibleCol) // the stale window: 45 columns blank
    expect(wide.end).toBeGreaterThanOrEqual(lastVisibleCol + VIEW_OVERSCAN_COLS)
    expect(wide.start).toBe(narrow.start)
  })

  it('a scroller of width 0 (minimised window) gives the first block only, and the real width the real window', () => {
    expect(columnWindow(0, 0, 7.15, CHUNK)).toEqual({ start: 0, end: 63 })
    expect(columnWindow(0, 2194, 7.15, CHUNK).end).toBeGreaterThan(300)
  })

  it('the panel works the window out again when the scroller changes size', () => {
    const src = readFileSync(new URL('./AlignmentPanel.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/new ResizeObserver\(\(\) => recomputeView\(\)\)/)
    expect(src).toMatch(/<Ruler [^>]*fromCol=\{view\.start\} toCol=\{view\.end\}/)
  })
})
