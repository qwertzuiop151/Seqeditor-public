// The ways to cut the circle of n parts into arcs are enumerated one at a time, in the order the planners always tried them (whole-app review stage 2, package 6, cc2-03:
// all 2^n of them were built as arrays before anything was planned, 2 GB for 20 parts and more than the heap of the window for 22; 31 parts gave none at all, because `1 << 31`
// is negative).
import { describe, expect, it } from 'vitest'
import { groupingCount, groupings, groupingsInOrder } from './typeIISPlan'

// the order the planners were built on, written out plainly: every set of at least two junctions as a bit mask, the arcs between them with the arc of part 0 first,
// fewest arcs first, then the shortest longest arc, then the mask
function reference(n: number): number[][][] {
  const rows: { mask: number; arcs: number[][] }[] = []
  for (let mask = 0; mask < 1 << n; mask++) {
    const bounds = [...Array(n).keys()].filter((i) => mask & (1 << i))
    if (bounds.length < 2) continue
    const arcs = bounds.map((b, k) => {
      const to = bounds[(k + 1) % bounds.length]
      const arc: number[] = []
      for (let i = (b + 1) % n; ; i = (i + 1) % n) {
        arc.push(i)
        if (i === to) break
      }
      return arc
    })
    const lead = arcs.findIndex((a) => a.includes(0))
    rows.push({ mask, arcs: [...arcs.slice(lead), ...arcs.slice(0, lead)] })
  }
  rows.sort((x, y) => x.arcs.length - y.arcs.length || Math.max(...x.arcs.map((a) => a.length)) - Math.max(...y.arcs.map((a) => a.length)) || x.mask - y.mask)
  return rows.map((r) => r.arcs)
}

describe('the groupings of the circle', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
    it(`${n} parts: ${2 ** n - n - 1} ways, the same ones in the same order as before`, () => {
      const got = [...groupingsInOrder(n)]
      expect(got).toHaveLength(groupingCount(n))
      expect(got).toEqual(reference(n))
      expect(groupings(n)).toEqual(got)
    })
  }

  it('every way covers every part once, in neighbouring arcs', () => {
    for (const arcs of groupingsInOrder(9)) {
      const flat = arcs.flat()
      expect([...flat].sort((a, b) => a - b)).toEqual([...Array(9).keys()])
      for (const arc of arcs) for (let i = 1; i < arc.length; i++) expect(arc[i]).toBe((arc[i - 1] + 1) % 9)
    }
  })

  it('a long list is not built before it is asked for: the first ways of 40 parts come at once, and the count is a number', () => {
    const it40 = groupingsInOrder(40)
    const first = it40.next().value as number[][]
    expect(first).toHaveLength(2)
    expect(first.flat()).toHaveLength(40)
    expect(groupingCount(40)).toBe(2 ** 40 - 41)
    // the first thousand are produced without any trouble (nothing of the other 10^12 exists)
    let taken = 1
    for (const _ of it40) if (++taken >= 1000) break
    expect(taken).toBe(1000)
  })

  it('31 parts have ways too (the mask of the old code could not name them)', () => {
    const first = groupingsInOrder(31).next()
    expect(first.done).toBe(false)
    expect((first.value as number[][]).flat()).toHaveLength(31)
  })
})
