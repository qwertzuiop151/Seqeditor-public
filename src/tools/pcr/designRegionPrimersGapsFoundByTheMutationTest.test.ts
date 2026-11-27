// Gaps in the tests of designRegionPrimers.ts that the mutation test of the PCR core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id
// of dev/whole-app-review/stage2/package6/mutation-test/mutations-pcr-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES } from '../cloning/cloningTypes'
import { MIN_EXISTING_ANCHOR } from '../cloning/existingOligos'
import { designRegionPrimers, existingEdgeOligo, minDesignRegion } from './designRegionPrimers'

function randomBases(n: number, seed: number): string {
  let a = seed | 0
  let s = ''
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    s += 'ACGT'[((t ^ (t >>> 14)) >>> 0) % 4]
  }
  return s
}

describe('pcr-63, pcr-70: the shortest region two primers can be designed for is two shortest annealing parts', () => {
  const edge = 2 * DEFAULT_RULES.minAnnealLen // written out here, not asked of the function under test

  it('minDesignRegion is that number for the default rules and for others', () => {
    expect(minDesignRegion()).toBe(edge)
    expect(minDesignRegion({ ...DEFAULT_RULES, minAnnealLen: 17 })).toBe(34)
  })

  it('one base less is refused with that reason; the size itself is not refused for its size', () => {
    const seq = randomBases(1000, 11)
    const refused = designRegionPrimers(seq, false, { start: 10, end: 10 + edge - 2 })
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.reason).toContain(`${edge} nt`)
    const exact = designRegionPrimers(seq, false, { start: 10, end: 10 + edge - 1 })
    if (!exact.ok) expect(exact.reason).not.toMatch(/shortest selection/)
  })

  it('a region of exactly two shortest parts is designed when both parts pass the rules, and the two primers then fill it exactly', () => {
    let designed = 0
    for (let seed = 1; seed <= 24; seed++) {
      const seq = randomBases(1500, seed)
      const d = designRegionPrimers(seq, false, { start: 100, end: 100 + edge - 1 })
      if (!d.ok) continue
      designed++
      expect(d.forward.sequence.length).toBe(DEFAULT_RULES.minAnnealLen)
      expect(d.reverse.sequence.length).toBe(DEFAULT_RULES.minAnnealLen)
    }
    expect(designed, 'constructs of 24 whose two edge parts of the shortest length pass the rules').toBeGreaterThan(0)
  })
})

describe('pcr-71: the second primer takes exactly the room the first leaves', () => {
  // constructs and sizes found by running the design on 150 constructs x 27 sizes: the two primers designed independently overlap there (together longer than the region), the second
  // is designed again within the room that is left, and passes the rules with ALL of that room. A room one base smaller makes these regions undesignable.
  it('the pair fills the region exactly: no base is left over and none is shared', () => {
    for (const [seed, size] of [[10, 40], [13, 40], [14, 40], [7, 41]]) {
      const seq = randomBases(1200, seed)
      const d = designRegionPrimers(seq, false, { start: 100, end: 100 + size - 1 })
      expect(d.ok, `construct ${seed}, region of ${size}`).toBe(true)
      if (d.ok) expect(d.forward.sequence.length + d.reverse.sequence.length, `construct ${seed}, region of ${size}`).toBe(size)
    }
  })
})

describe('pcr-64, pcr-65: an oligo of the tables at the edge of the region', () => {
  const seq = randomBases(3000, 20261120)
  const region = { start: 500, end: 900 }
  const bases = seq.slice(region.start, region.end + 1)
  const tpl = { seq, circular: true, offset: region.start, length: bases.length }

  it('is reused from the shortest length that counts as an existing oligo: exactly that long is in, one base less is out', () => {
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'anchor', sequence: bases.slice(0, MIN_EXISTING_ANCHOR) }])?.existingName).toBe('anchor')
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'short', sequence: bases.slice(0, MIN_EXISTING_ANCHOR - 1) }])).toBeNull()
  })

  it('of two entries with the same bases (a re-ordered oligo) the FIRST of the list is the one that is used', () => {
    const s = bases.slice(0, 24)
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'first', sequence: s }, { name: 'second', sequence: s }])?.existingName).toBe('first')
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'second', sequence: s }, { name: 'first', sequence: s }])?.existingName).toBe('second')
  })
})
