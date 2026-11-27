// Gaps in the tests of regionMapData.ts that the mutation test of the PCR core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id of
// dev/whole-app-review/stage2/package6/mutation-test/mutations-pcr-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { findRegionPrimerPairs } from './primersForRegion'
import { buildPairMap } from './regionMapData'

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

describe('pcr-79: a region of ONE base in the live map of a pair', () => {
  const T = dna(3000, 7)
  const oligos = [{ name: 'oF', sequence: T.slice(100, 122) }, { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }]

  it('is marked on that one base of the stretch: start equals end, in the coordinates of the stretch that begins at the forward primer', () => {
    const region = { start: 1000, end: 1000 }
    const pair = findRegionPrimerPairs(T, true, oligos, region, { mode: 'full', maxProduct: 100000 }).pairs[0]
    const m = buildPairMap({ sequence: T, region, pair, features: {}, primers: {} })
    expect(m.region).toEqual({ start: 900, end: 900 })
  })

  it('a region of two bases and one that ends the stretch are marked as they are', () => {
    const region = { start: 1000, end: 1001 }
    const pair = findRegionPrimerPairs(T, true, oligos, region, { mode: 'full', maxProduct: 100000 }).pairs[0]
    expect(buildPairMap({ sequence: T, region, pair, features: {}, primers: {} }).region).toEqual({ start: 900, end: 901 })
    const last = { start: 2099, end: 2099 }
    const pairLast = findRegionPrimerPairs(T, true, oligos, last, { mode: 'full', maxProduct: 100000 }).pairs[0]
    expect(buildPairMap({ sequence: T, region: last, pair: pairLast, features: {}, primers: {} }).region).toEqual({ start: 1999, end: 1999 })
  })
})
