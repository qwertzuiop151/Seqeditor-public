// The ways to give the junctions of a one-pot ring their enzymes are ranked BEFORE the list is cut (whole-app review stage 2, package 6, cc1b-03): they were listed depth first and
// the list stopped at the first 20000, so that from about ten junctions with three enzymes the first junctions never got the later enzymes, and a plan that needs one of
// them there was reported as "no one-pot plan" (the overhang AGC after the first part, readable only with SapI).
import { describe, expect, it } from 'vitest'
import { enzymeAssignments } from './enzymeRanking'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

// the ranking the planners were built on, written out plainly (all of the k^n listed, then ranked): every enzyme used first, then the most parts flanked by one enzyme
// on both sides, then the most even use, then the order of listing
function reference(n: number, k: number, pinned: (number | undefined)[]): number[][] {
  const all: number[][] = []
  const cur: number[] = []
  const walk = (j: number) => {
    if (j === n) return void all.push(cur.slice())
    for (const e of pinned[j] !== undefined ? [pinned[j] as number] : [...Array(k).keys()]) {
      cur.push(e)
      walk(j + 1)
      cur.pop()
    }
  }
  walk(0)
  const uses = (a: number[]) => [...Array(k).keys()].map((e) => a.filter((x) => x === e).length)
  const flanked = (a: number[]) => a.filter((e, j) => e === a[(j - 1 + n) % n]).length
  const key = (a: number[]) => [uses(a).every((c) => c > 0) ? 0 : 1, -flanked(a), -Math.min(...uses(a))]
  return all
    .map((a, i) => ({ a, i, key: key(a) }))
    .sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2] || x.i - y.i)
    .map((x) => x.a)
}

describe('enzymeAssignments', () => {
  for (const [n, k, pinned] of [
    [1, 2, []],
    [2, 2, []],
    [5, 2, []],
    [6, 3, []],
    [7, 3, [undefined, 2]],
    [8, 2, [1]],
    [5, 4, []],
    [4, 3, [0, 1, 2, 0]],
  ] as [number, number, (number | undefined)[]][]) {
    it(`${n} junctions, ${k} enzymes${pinned.length ? `, pinned ${JSON.stringify(pinned)}` : ''}: every way, in the order the planners were built on`, () => {
      expect(enzymeAssignments(n, k, pinned)).toEqual(reference(n, k, pinned))
    })
  }

  it('a cut list is the best-ranked part of the ranking, not the first part of the listing', () => {
    const full = reference(8, 3, [])
    const cut = enzymeAssignments(8, 3, [], 500)
    expect(cut).toHaveLength(500)
    // the first of them are the very best (every enzyme used, fewest changes of enzyme around the ring)
    expect(cut.slice(0, 100)).toEqual(full.slice(0, 100))
    // and every enzyme reaches every junction
    for (let j = 0; j < 8; j++) for (let e = 0; e < 3; e++) expect(cut.some((a) => a[j] === e)).toBe(true)
  })

  for (const [n, k] of [[10, 3], [11, 3], [16, 2], [8, 4]] as const) {
    it(`${n} junctions, ${k} enzymes (more than the 20000 that are kept): the first junction gets every enzyme`, () => {
      const a = enzymeAssignments(n, k, [])
      expect(a.length).toBeLessThanOrEqual(20000)
      expect(a.length).toBeLessThan(k ** n)
      for (let j = 0; j < n; j++) for (let e = 0; e < k; e++) expect(a.some((x) => x[j] === e)).toBe(true)
    })
  }

  it('a pinned junction keeps its enzyme in every way', () => {
    const a = enzymeAssignments(10, 3, [2])
    expect(a.length).toBeGreaterThan(0)
    expect(a.every((x) => x[0] === 2)).toBe(true)
  })
})

describe('a one-pot plan for ten parts and three enzymes', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, k) => ({ id: 'p' + k, name: 'P' + k, sequence: randomDna(350 + 15 * k, 2300 + k, ALL_SITES) }))
  const run = (n: number, extra: object) => planCloning(mk(n), { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot', enzymes: ['BsaI', 'BsmBI', 'SapI'], candidates: false, ...extra } })
  const after0 = (p: Exclude<ReturnType<typeof run>, { failed: true }>) => p.junctions.find((j) => j.afterPart === 0)

  it('finds a chosen overhang that only the third enzyme reads at the first junction, without the enzyme being named', () => {
    const withEnzyme = run(10, { overhangs: { 0: 'AGC' }, junctionEnzymes: { 0: 'SapI' } })
    expect(isFailure(withEnzyme)).toBe(false)
    const alone = run(10, { overhangs: { 0: 'AGC' } })
    expect(isFailure(alone) ? alone.reason : '').toBe('')
    if (isFailure(alone)) return
    expect(after0(alone)?.sequence).toBe('AGC')
    expect(after0(alone)?.enzyme).toBe('SapI')
  })
})
