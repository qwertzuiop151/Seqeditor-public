import { describe, it, expect } from 'vitest'
import { assignRows, intervalsOverlap } from './stacking'

describe('intervalsOverlap', () => {
  it('detects inclusive overlap', () => {
    expect(intervalsOverlap({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(true) // share bp 10
    expect(intervalsOverlap({ start: 0, end: 9 }, { start: 10, end: 20 })).toBe(false) // abutting
  })

  it('handles origin-wrapping intervals on a circle', () => {
    // wrap covers [90..99] and [0..4] on a 100bp circle
    const wrap = { start: 90, end: 4 }
    expect(intervalsOverlap(wrap, { start: 2, end: 8 }, 100)).toBe(true) // hits head
    expect(intervalsOverlap(wrap, { start: 95, end: 98 }, 100)).toBe(true) // hits tail
    expect(intervalsOverlap(wrap, { start: 10, end: 80 }, 100)).toBe(false) // middle gap
  })
})

describe('assignRows', () => {
  it('puts disjoint intervals on one row', () => {
    const { rows, rowCount } = assignRows([
      { start: 0, end: 5 },
      { start: 6, end: 10 },
      { start: 11, end: 20 },
    ])
    expect(rowCount).toBe(1)
    expect(rows).toEqual([0, 0, 0])
  })

  it('stacks three mutually overlapping intervals into three rows', () => {
    const { rows, rowCount } = assignRows([
      { start: 0, end: 30 },
      { start: 10, end: 40 },
      { start: 20, end: 50 },
    ])
    expect(rowCount).toBe(3)
    expect(new Set(rows).size).toBe(3) // all distinct
  })

  it('row count equals the maximum overlap depth', () => {
    // depth 2 region [10,20], everything else depth 1
    const { rowCount } = assignRows([
      { start: 0, end: 20 },
      { start: 10, end: 30 },
      { start: 40, end: 50 },
    ])
    expect(rowCount).toBe(2)
  })

  it('keeps abutting intervals on the same row', () => {
    const { rowCount } = assignRows([
      { start: 0, end: 9 },
      { start: 10, end: 19 },
    ])
    expect(rowCount).toBe(1)
  })

  it('preserves input order in the returned rows array', () => {
    const { rows } = assignRows([
      { start: 20, end: 50 }, // input index 0, starts latest
      { start: 0, end: 30 }, // input index 1, starts earliest
    ])
    expect(rows.length).toBe(2)
    // index 1 (earliest start) is placed on row 0 first
    expect(rows[1]).toBe(0)
    expect(rows[0]).toBe(1)
  })

  it('never overlaps two intervals in the same row (circular)', () => {
    const intervals = [
      { start: 90, end: 4 }, // wraps
      { start: 2, end: 8 },
      { start: 95, end: 99 },
    ]
    const { rows } = assignRows(intervals, 100)
    // any pair sharing a row must not overlap
    for (let i = 0; i < intervals.length; i++)
      for (let j = i + 1; j < intervals.length; j++)
        if (rows[i] === rows[j]) expect(intervalsOverlap(intervals[i], intervals[j], 100)).toBe(false)
  })
})
