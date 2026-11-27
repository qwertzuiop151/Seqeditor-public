// The end-gap modes the anchor-chain core uses (global between anchors, local start / local end at a
// read's free sides) against an INDEPENDENT formulation: a top-down recursion for a global affine
// alignment of every sub-rectangle, maximised over the starts and ends each mode allows. Same idea as
// tier-0 check B in dev/align-verify/alignment-invariants.mjs, for the modes added on 2026-11-03.
import { describe, expect, it } from 'vitest'
import { alignAffine, ALL_ENDS_FREE, NO_ENDS_FREE, SEQALIGNER_SCORES, type EndGaps } from './semiGlobalAffine'

const SC = SEQALIGNER_SCORES

/** Best GLOBAL affine score of a vs b, every gap charged (open for the first column, extend after). */
function globalScore(a: string, b: string): number {
  const memo = new Map<string, number>()
  // state: 0 = last column a pair (or start), 1 = last column a gap in b (a consumed), 2 = gap in a
  const rec = (i: number, j: number, st: number): number => {
    if (i === a.length && j === b.length) return 0
    const key = `${i},${j},${st}`
    const hit = memo.get(key)
    if (hit !== undefined) return hit
    let best = -Infinity
    if (i < a.length && j < b.length) best = Math.max(best, (a[i] === b[j] ? SC.match : SC.mismatch) + rec(i + 1, j + 1, 0))
    if (i < a.length) best = Math.max(best, (st === 1 ? SC.gapExtend : SC.gapOpen) + rec(i + 1, j, 1))
    if (j < b.length) best = Math.max(best, (st === 2 ? SC.gapExtend : SC.gapOpen) + rec(i, j + 1, 2))
    memo.set(key, best)
    return best
  }
  return rec(0, 0, 0)
}

/** The mode's optimum, by enumerating the starts and ends it allows. */
function bruteForce(ref: string, q: string, e: EndGaps): number {
  const n = ref.length, m = q.length
  let best = -Infinity
  for (let a = 0; a <= n; a++) for (let c = 0; c <= m; c++) {
    const startOk = e.localStart || (a === 0 && c === 0) || (a > 0 && c === 0 && e.refStart) || (c > 0 && a === 0 && e.queryStart)
    if (!startOk) continue
    for (let b = a; b <= n; b++) for (let d = c; d <= m; d++) {
      const endOk = e.localEnd || (b === n && d === m) || (b < n && d === m && e.refEnd) || (d < m && b === n && e.queryEnd)
      if (!endOk) continue
      best = Math.max(best, globalScore(ref.slice(a, b), q.slice(c, d)))
    }
  }
  return best
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) >>> 8) / 16777216
}
const dna = (len: number, r: () => number) => Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')

const MODES: Array<[string, EndGaps]> = [
  ['global (between two anchors)', NO_ENDS_FREE],
  ['semi-global (all ends free)', ALL_ENDS_FREE],
  ['left extension (local start, pinned end)', { refStart: true, queryStart: true, refEnd: false, queryEnd: false, localStart: true }],
  ['right extension (pinned start, local end)', { refStart: false, queryStart: false, refEnd: true, queryEnd: true, localEnd: true }],
]

describe('alignAffine end modes against an independent recursion', () => {
  for (const [name, ends] of MODES) {
    it(`${name}: the optimum, and strings that hold exactly the two sequences`, () => {
      const r = rng(name.length * 97)
      for (let k = 0; k < 150; k++) {
        const ref = dna(Math.floor(r() * 7), r)
        const q = dna(Math.floor(r() * 7), r)
        const got = alignAffine(ref, q, SC, ends)
        expect(got.score, `${name} ${ref}/${q}`).toBeCloseTo(bruteForce(ref, q, ends), 9)
        expect(got.refAligned.replace(/-/g, '')).toBe(ref)
        expect(got.queryAligned.replace(/-/g, '')).toBe(q)
        expect(got.refAligned.length).toBe(got.queryAligned.length)
      }
    })
  }
})
