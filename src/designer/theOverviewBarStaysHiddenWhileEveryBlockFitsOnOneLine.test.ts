// Issue #247: hide the Designer overview bar whenever every block fits on one line (no sideways overflow in single-row mode, only one row in wrapped mode).
import { describe, expect, it } from 'vitest'
import { overviewNeeded } from './designOverview'

const rect = (top: number, left = 0, width = 100, height = 60) => ({ top, bottom: top + height, left, right: left + width })

describe('overviewNeeded (issue #247)', () => {
  it('in single-row mode, returns false when content fits and true when it overflows sideways', () => {
    expect(overviewNeeded({ wrap: false, clientWidth: 1000, scrollWidth: 600, clientHeight: 400, scrollHeight: 400, rects: [rect(0)] })).toBe(false)
    expect(overviewNeeded({ wrap: false, clientWidth: 1000, scrollWidth: 1001, clientHeight: 400, scrollHeight: 400, rects: [rect(0)] })).toBe(false)
    expect(overviewNeeded({ wrap: false, clientWidth: 1000, scrollWidth: 1200, clientHeight: 400, scrollHeight: 400, rects: [rect(0)] })).toBe(true)
  })

  it('in wrapped mode, returns false when all blocks sit on one row and true when blocks wrap onto a second row', () => {
    expect(overviewNeeded({ wrap: true, clientWidth: 1000, scrollWidth: 1000, clientHeight: 400, scrollHeight: 120, rects: [rect(10, 0), rect(10, 120), rect(11, 240)] })).toBe(false)
    expect(overviewNeeded({ wrap: true, clientWidth: 1000, scrollWidth: 1000, clientHeight: 400, scrollHeight: 200, rects: [rect(10, 0), rect(10, 120), rect(90, 0)] })).toBe(true)
    expect(overviewNeeded({ wrap: true, clientWidth: 1000, scrollWidth: 1000, clientHeight: 100, scrollHeight: 180, rects: [rect(10, 0)] })).toBe(true)
  })
})
