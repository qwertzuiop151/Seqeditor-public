// Gaps in the tests of primersForRegion.ts that the mutation test of the PCR core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id of
// dev/whole-app-review/stage2/package6/mutation-test/mutations-pcr-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { findRegionPrimerPairs, productContainsRegion } from './primersForRegion'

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
const opts = { mode: 'full' as const, maxProduct: 100000 }
const T = dna(3000, 7)
const fwd = { name: 'oF', sequence: T.slice(100, 122) }
const rev = { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }

describe('pcr-47, pcr-50: a region on a LINEAR template (the tests so far used a circular one)', () => {
  it('needs the product to reach the first and the last base of the region: the primer edges themselves are inside', () => {
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 99, end: 1500 }, opts).pairs).toHaveLength(0)
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 100, end: 1500 }, opts).pairs).toHaveLength(1) // the region begins on the first base of the forward primer
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 1000, end: 2099 }, opts).pairs).toHaveLength(1) // and ends on the last base of the product
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 1000, end: 2100 }, opts).pairs).toHaveLength(0)
  })

  it('a region of ONE base is a region: start equals end', () => {
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 1000, end: 1000 }, opts).pairs).toHaveLength(1)
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 1000, end: 1000 }, opts).pairs).toHaveLength(1)
  })

  it('a region that spans the origin has no place on a linear template', () => {
    expect(findRegionPrimerPairs(T, false, [fwd, rev], { start: 2900, end: 50 }, opts).pairs).toHaveLength(0)
  })
})

describe('pcr-48, pcr-53: a product as long as the whole circular molecule copies every base of it', () => {
  // a forward primer on 100..121 and a reverse primer annealing on 78..99, pointing at each other round the origin: 3000 bases in all
  const around = [{ name: 'oF', sequence: T.slice(100, 122) }, { name: 'oR', sequence: revComp(T.slice(78, 100)) }]

  it('the pair is listed with the size of the molecule, and any region is in it, one that spans the first base of the product included', () => {
    const res = findRegionPrimerPairs(T, true, around, { start: 50, end: 150 }, opts)
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].length).toBe(3000)
    expect(findRegionPrimerPairs(T, true, around, { start: 2990, end: 20 }, opts).pairs).toHaveLength(1)
  })

  it('a region that starts on the base after the last one is no region, whatever the pair', () => {
    expect(findRegionPrimerPairs(T, true, around, { start: 3000, end: 5 }, opts).pairs).toEqual([])
    expect(findRegionPrimerPairs(T, true, around, { start: 2999, end: 5 }, opts).pairs).toHaveLength(1)
  })

  it('productContainsRegion on hits that make a product of exactly the molecule: true for a region across its start', () => {
    const N = 1000
    const f = { name: 'f', start: 100, end: 119, strand: 1 as const, forward: true, matchLen: 20, oligoLen: 20 }
    const r = { name: 'r', start: 80, end: 99, strand: -1 as const, forward: false, matchLen: 20, oligoLen: 20 }
    expect(productContainsRegion(f, r, { start: 50, end: 150 }, N, true)).toBe(true)
  })
})

describe('pcr-51, pcr-52: an oligo of exactly ten bases is a primer', () => {
  it('the shortest oligo considered by default is ten bases long: 10 is in, 9 is out', () => {
    const f10 = { name: 'f10', sequence: T.slice(100, 110) }
    const r10 = { name: 'r10', sequence: revComp(T.slice(2090, 2100)) }
    const res = findRegionPrimerPairs(T, true, [f10, r10], { start: 1000, end: 1500 }, opts)
    expect(res.considered).toBe(2)
    expect(res.pairs).toHaveLength(1)
    const f9 = { name: 'f9', sequence: T.slice(100, 109) }
    expect(findRegionPrimerPairs(T, true, [f9, r10], { start: 1000, end: 1500 }, opts).considered).toBe(1)
  })
})

describe('pcr-54: a product exactly as large as the limit is listed', () => {
  it('2000 bases with the limit 2000: listed; with 1999: not', () => {
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 1000, end: 1500 }, { ...opts, maxProduct: 2000 }).pairs).toHaveLength(1)
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 1000, end: 1500 }, { ...opts, maxProduct: 1999 }).pairs).toHaveLength(0)
  })
})

describe('pcrt-11: one oligo that two lists write differently carries its name once', () => {
  it('the same name over the same bases, written in lower case, is one primer with one name (the tables merge only exact duplicates)', () => {
    const spelled = { name: 'oF', sequence: fwd.sequence.toLowerCase() }
    const res = findRegionPrimerPairs(T, true, [fwd, spelled, rev], { start: 1000, end: 1500 }, opts)
    expect(res.considered).toBe(2)
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].fwd.names).toEqual(['oF'])
  })

  it('and a second NAME for the same bases is kept, in the order the oligos came', () => {
    const res = findRegionPrimerPairs(T, true, [fwd, { name: 'oF_reorder', sequence: fwd.sequence.toLowerCase() }, { name: 'oF', sequence: fwd.sequence }, rev], { start: 1000, end: 1500 }, opts)
    expect(res.pairs[0].fwd.names).toEqual(['oF', 'oF_reorder'])
  })
})
