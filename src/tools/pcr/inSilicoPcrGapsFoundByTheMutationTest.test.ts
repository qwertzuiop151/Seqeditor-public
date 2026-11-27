// Gaps in the tests of inSilicoPcr.ts that the mutation test of the PCR core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id of
// dev/whole-app-review/stage2/package6/mutation-test/mutations-pcr-core.mjs) and fails against it: run the runner with `--ids <id>` to see it red.
import { describe, expect, it } from 'vitest'
import { ampliconLength, crossedAmpliconLength, findBindingSites, inSilicoPcr, reverseComplement } from './inSilicoPcr'

function randomBases(n: number, seed: number): string {
  let a = seed >>> 0
  let out = ''
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    out += 'ACGT'[(((t ^ (t >>> 14)) >>> 0) / 4294967296 * 4) | 0]
  }
  return out
}
const otherBase = (b: string) => (b === 'A' ? 'C' : 'A')

// ---- pcr-02: the searched copy of a circular template is one base too short at the origin ------------------------------------------------------------------------------------
describe('pcr-02: the exact 3-prime window of a primer on a circular template, wherever it starts', () => {
  const TEMPLATE = randomBases(60, 3)
  const K = 12
  const FLAP = 'GGATCCGGATCC'

  it('is found at every start, across the origin included: forward site at the window end, reverse site at the window start', () => {
    const N = TEMPLATE.length
    for (let start = 0; start < N; start++) {
      const window = (TEMPLATE + TEMPLATE).slice(start, start + K) // the K bases from `start` on, round the origin
      const forward = findBindingSites(TEMPLATE, true, { name: 'f', sequence: FLAP + window }, K).filter((s) => s.strand === 1).map((s) => s.pos3)
      expect(forward, `forward window at ${start}`).toContain(((start + K - 1) % N) + 1)
      const reverse = findBindingSites(TEMPLATE, true, { name: 'r', sequence: FLAP + reverseComplement(window) }, K).filter((s) => s.strand === -1).map((s) => s.pos3)
      expect(reverse, `reverse window at ${start}`).toContain(start + 1)
    }
  })

  it('is found once, not twice, when the window lies across the origin: a site is one place', () => {
    const N = TEMPLATE.length
    for (let start = N - K + 1; start < N; start++) {
      const window = (TEMPLATE + TEMPLATE).slice(start, start + K)
      expect(findBindingSites(TEMPLATE, true, { name: 'f', sequence: window }, K).filter((s) => s.strand === 1), `window at ${start}`).toHaveLength(1)
    }
  })

  it('on a LINEAR template the window that would cross the origin is not found', () => {
    const N = TEMPLATE.length
    for (let start = N - K + 1; start < N; start++) {
      const window = (TEMPLATE + TEMPLATE).slice(start, start + K)
      expect(findBindingSites(TEMPLATE, false, { name: 'f', sequence: window }, K).filter((s) => s.strand === 1), `window at ${start}`).toEqual([])
    }
  })
})

// ---- pcr-06: the sites are listed in the order of the template -----------------------------------------------------------------------------------------------------------------------
describe('pcr-06: the binding sites of a primer are listed by position along the template, the first on the template first', () => {
  it('a window that occurs three times is listed 1, then the second, then the third site, on the top and on the bottom strand alike', () => {
    const window = 'GATTACAGATTC'
    const filler = (n: number, seed: number) => randomBases(n, seed).replace(/GATTACA/g, 'CCCCCCC')
    const template = filler(30, 1) + window + filler(40, 2) + window + filler(35, 3) + window + filler(25, 4)
    const at = [30, 30 + 12 + 40, 30 + 12 + 40 + 12 + 35]
    const fwd = findBindingSites(template, false, { name: 'f', sequence: window }, 12).filter((s) => s.strand === 1).map((s) => s.pos3)
    expect(fwd).toEqual(at.map((p) => p + 12))
    const rev = findBindingSites(template, false, { name: 'r', sequence: reverseComplement(window) }, 12).filter((s) => s.strand === -1).map((s) => s.pos3)
    expect(rev).toEqual(at.map((p) => p + 1))
    // both strands in one list: ascending by position of the 3' base
    const both = findBindingSites(template, false, { name: 'p', sequence: window }, 12)
    const positions = both.map((s) => s.pos3)
    expect(positions).toEqual([...positions].sort((x, y) => x - y))
  })
})

// ---- pcr-08: a forward and a reverse 3' end on the same base -------------------------------------------------------------------------------------------------------------------------
describe('pcr-08: the product of two primers whose 3-prime ends meet on ONE base of a linear template', () => {
  it('has the length of the two primers less that base: the reverse site on the forward 3-prime base is downstream by nothing', () => {
    expect(ampliconLength(50, 50, 20, 25, 300, false)).toBe(44)
    expect(ampliconLength(51, 50, 20, 25, 300, false)).toBeNull() // one base upstream: no product on a linear template
    expect(ampliconLength(49, 50, 20, 25, 300, false)).toBe(45)
  })
})

// ---- pcr-12, pcr-13: crossed 3-prime ends ---------------------------------------------------------------------------------------------------------------------------------------------------
/**
 * Two primers whose 3' ends crossed by d bases: the d + 1 template bases T from the reverse 3' base b to the forward 3' base a are the last d + 1 bases of the forward primer and the first d + 1 of the
 * reverse primer on the top strand. `mismatchAt` (0..d) makes the reverse primer disagree with the forward one at that base of the overlap.
 */
function crossedPair(len: number, d: number, seed: number, mismatchAt?: number) {
  const T = randomBases(d + 1, seed)
  const fwd = randomBases(len - (d + 1), seed + 100) + T
  const revTopOverlap = T.split('').map((b, x) => (x === mismatchAt ? otherBase(b) : b)).join('')
  const revTop = revTopOverlap + randomBases(len - (d + 1), seed + 200)
  return { fwd, rev: reverseComplement(revTop) }
}
const B = 100 // the position of the reverse 3' base; the forward 3' base is at B + d

describe('pcr-12: the last base of the overlap, the forward 3-prime base, is compared', () => {
  it('a disagreement exactly there makes no product; the same primers agreeing there make one of the length LpA + LpB - 1 - d', () => {
    const d = 5
    const bad = crossedPair(25, d, 7, d)
    expect(crossedAmpliconLength(B + d, B, bad.fwd, bad.rev, 12, 400, false)).toBeNull()
    const good = crossedPair(25, d, 7)
    expect(crossedAmpliconLength(B + d, B, good.fwd, good.rev, 12, 400, false)).toBe(25 + 25 - 1 - d)
  })

  it('a disagreement at any base of the overlap that lies in a 3-prime k of either primer makes no product', () => {
    const d = 8
    for (let x = 0; x <= d; x++) {
      const p = crossedPair(30, d, 9, x)
      expect(crossedAmpliconLength(B + d, B, p.fwd, p.rev, 12, 400, false), `mismatch at ${x}`).toBeNull()
    }
  })
})

describe('pcr-13: a base of the overlap that lies in neither primer\'s 3-prime k bases is not compared', () => {
  it('a disagreement exactly k bases before the forward 3-prime base (and k bases past the reverse one) still makes the product', () => {
    const k = 12
    const d = 2 * k // x = d - k = k: the base is the (k+1)th from the forward 3' end and the (k+1)th from the reverse 3' end
    const p = crossedPair(40, d, 5, k)
    expect(crossedAmpliconLength(B + d, B, p.fwd, p.rev, k, 400, false)).toBe(40 + 40 - 1 - d)
    // one base closer to either 3' end it is compared, and the product is gone
    const near = crossedPair(40, d, 5, k - 1)
    expect(crossedAmpliconLength(B + d, B, near.fwd, near.rev, k, 400, false)).toBeNull()
    const nearForward = crossedPair(40, d, 5, k + 1)
    expect(crossedAmpliconLength(B + d, B, nearForward.fwd, nearForward.rev, k, 400, false)).toBeNull()
  })
})

// ---- pcr-16: the default exact 3-prime match is 12 -----------------------------------------------------------------------------------------------------------------------------------------
describe('pcr-16: without a k the exact 3-prime match is 12 bases', () => {
  it('a primer whose last 11 bases match and whose 12th from the 3-prime end does not is no binding site; with all 12 it is', () => {
    const template = randomBases(200, 21)
    const exact = template.slice(80, 92) // 12 bases
    const withMismatch = otherBase(exact[0]) + exact.slice(1)
    const flap = 'TTTTTTTTTT'
    const fwdExact = inSilicoPcr(template, false, [{ name: 'p', sequence: flap + exact }])
    expect(fwdExact.k).toBe(12)
    expect(fwdExact.sites.filter((s) => s.strand === 1).map((s) => s.pos3)).toContain(92)
    const fwdOff = inSilicoPcr(template, false, [{ name: 'p', sequence: flap + withMismatch }])
    expect(fwdOff.sites.filter((s) => s.strand === 1)).toEqual([])
  })
})
