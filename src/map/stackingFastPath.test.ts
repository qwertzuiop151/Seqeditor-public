// assignRows keeps one summary per row since 04.11.2026 (performance review). It must give the SAME rows as the
// original first-fit with a pairwise overlap check, which this test rebuilds as the oracle from intervalsOverlap.
import { describe, expect, it } from 'vitest'
import { assignRows, intervalsOverlap, type Interval } from './stacking'

function oracle(intervals: Interval[], seqLen?: number) {
  const order = intervals.map((_, i) => i).sort((i, j) => intervals[i].start - intervals[j].start || intervals[i].end - intervals[j].end)
  const rows = new Array<number>(intervals.length).fill(0)
  const members: number[][] = []
  for (const idx of order) {
    let r = members.findIndex((row) => !row.some((m) => intervalsOverlap(intervals[idx], intervals[m], seqLen)))
    if (r === -1) { r = members.length; members.push([]) }
    members[r].push(idx)
    rows[idx] = r
  }
  return { rows, rowCount: members.length }
}

function rnd(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) }

describe('assignRows: per-row summary equals the pairwise first-fit', () => {
  it('random linear and circular sets, with wrapping intervals, ties and single bases', () => {
    const r = rnd(42)
    for (let t = 0; t < 600; t++) {
      const L = 50 + Math.floor(r() * 5000)
      const n = 1 + Math.floor(r() * 120)
      const circular = t % 2 === 0
      const ivs: Interval[] = []
      for (let i = 0; i < n; i++) {
        const start = Math.floor(r() * L)
        const len = Math.floor(r() * (t % 5 === 0 ? L : L / 8))
        let end = start + len
        if (end > L - 1) end = circular ? end - L : L - 1
        ivs.push(r() < 0.1 ? { start, end: start } : { start, end })
        if (r() < 0.05) ivs.push({ ...ivs[ivs.length - 1] }) // exact duplicates
      }
      const seqLen = circular ? L : undefined
      const linearOnly = circular ? ivs : ivs.filter((iv) => iv.end >= iv.start)
      expect(assignRows(linearOnly, seqLen), `case ${t}`).toEqual(oracle(linearOnly, seqLen))
    }
  })
  it('falls back to the pairwise check outside the sequence or with reversed intervals and no length', () => {
    const odd: Interval[] = [{ start: 5, end: 2 }, { start: 0, end: 10 }, { start: 3, end: 4 }]
    expect(assignRows(odd)).toEqual(oracle(odd))
    const outside: Interval[] = [{ start: 90, end: 120 }, { start: 95, end: 99 }, { start: 98, end: 5 }]
    expect(assignRows(outside, 100)).toEqual(oracle(outside, 100))
  })
  it('is linear in practice: 10 000 annotations well under 50 ms', () => {
    const r = rnd(3)
    const ivs: Interval[] = Array.from({ length: 10000 }, () => { const s = Math.floor(r() * 5e6); return { start: s, end: Math.min(5e6 - 1, s + Math.floor(r() * 3000)) } })
    const t0 = performance.now()
    assignRows(ivs, 5e6)
    expect(performance.now() - t0).toBeLessThan(50)
  })
})
