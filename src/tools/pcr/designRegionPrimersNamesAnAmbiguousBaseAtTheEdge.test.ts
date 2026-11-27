// Design: when an ambiguity code (N) lies among the first bases from a region's edge, every candidate annealing part holds it, and the reason says that
// (review findings pcr1-12 / pcr2-12). It used to say "its 3' end is not unique on the template" (and the G/C rules): a primer with an ambiguity code has no binding
// site, which the uniqueness rule counted as "not unique", and the base that was the cause was never named.
import { describe, expect, it } from 'vitest'
import { designRegionPrimers } from './designRegionPrimers'
import { DEFAULT_RULES } from '../cloning/cloningTypes'

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const dna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}

const region = { start: 100, end: 600 } // 2000-bp circle, 501-bp region
const withBase = (T: string, at: number, base: string) => T.slice(0, at) + base + T.slice(at + 1)

describe('an ambiguity code among the first bases from the edge of the region', () => {
  it('is named as the cause at the start of the region, and at the end of it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const T = dna(2000, seed)
      expect(designRegionPrimers(T, true, region).ok, `seed ${seed}: the clean template gets a design`).toBe(true)
      const atStart = designRegionPrimers(withBase(T, region.start + 10, 'N'), true, region)
      expect(atStart.ok).toBe(false)
      if (!atStart.ok) {
        expect(atStart.reason).toBe(`No forward primer at the start of the selection: an ambiguous base (N) lies in the first ${DEFAULT_RULES.minAnnealLen} nt of the selection.`)
        expect(atStart.reason).not.toMatch(/not unique/)
      }
      const atEnd = designRegionPrimers(withBase(T, region.end - 10, 'R'), true, region)
      expect(atEnd.ok).toBe(false)
      if (!atEnd.ok) {
        expect(atEnd.reason).toBe(`No reverse primer at the end of the selection: an ambiguous base (R) lies in the last ${DEFAULT_RULES.minAnnealLen} nt of the selection.`)
      }
    }
  })

  it('names every code that is there, once', () => {
    const T = dna(2000, 2)
    const two = withBase(withBase(T, region.start + 3, 'N'), region.start + 9, 'Y')
    const got = designRegionPrimers(two, true, region)
    expect(got.ok).toBe(false)
    if (!got.ok) expect(got.reason).toMatch(/an ambiguous base \(N, Y\) lies in the first/)
  })

  it('does not stand in the way when it lies beyond the shortest candidates: the primer is designed from the bases before it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const got = designRegionPrimers(withBase(dna(2000, seed), region.start + 50, 'N'), true, region)
      expect(got.ok, `seed ${seed}`).toBe(true)
      if (got.ok) expect(got.forward.sequence).not.toContain('N')
    }
  })
})
