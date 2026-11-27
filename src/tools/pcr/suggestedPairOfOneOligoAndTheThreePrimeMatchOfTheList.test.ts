// Two things about the pairs the Suggested view lists:
//  - a pair whose forward and reverse primer are ONE oligo (it binds the two ends of an inverted repeat) is one primer in the reaction, in the Suggested view's own check
//    and in the reaction "Open in Manual" hands over: two copies of it doubled the sites (4) and the products (4 equal ones) of the one product (review finding of the
//    verifier of pcr2-07);
//  - the header's exact 3' match drives the LIST as well as the check of each pair: the list used to ask for a hidden 3' anchor of 15 nt, so a pair was listed that its
//    own check did not find at k = 17..20 and an oligo annealing with 12..14 nt, which the check at k = 12 finds, was never listed (findings pcr1-09 / pcr2-01).
import { describe, expect, it } from 'vitest'
import { findRegionPrimerPairs, pairPrimers, simulatePair } from './primersForRegion'
import { inSilicoPcr } from './inSilicoPcr'
import { pairSearchOptions, primersOfPair } from './pcrWorkbench'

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
const randomDna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A'] ?? 'N').join('')

describe('a suggested pair of ONE oligo', () => {
  // a 3000 bp circle with an inverted repeat X (500..699) ... rc(X) (1500..1699); the oligo O = X[175..200) binds forward in X and, as a reverse primer, in rc(X)
  const X = randomDna(200, 21)
  const T = randomDna(500, 22) + X + randomDna(800, 23) + comp(X) + randomDna(1300, 24)
  const O = X.slice(175, 200)
  const pair = findRegionPrimerPairs(T, true, [{ name: 'oIR', sequence: O }], { start: 900, end: 1000 }, { mode: 'full', maxProduct: 10000 }).pairs[0]

  it('is listed with the independent size 25 + 25 - 1 + (1501 - 700) = 850', () => {
    expect(pair.length).toBe(850)
    expect(pair.fwd).toBe(pair.rev)
  })

  it('is one primer in the reaction: "Open in Manual" holds the oligo once, and the PCR of the reaction is 2 sites and the one product', () => {
    const reaction = primersOfPair(pair)
    expect(reaction).toEqual([{ name: 'oIR', sequence: O }])
    expect(pairPrimers(pair)).toEqual(reaction)
    const r = inSilicoPcr(T, true, reaction, { k: 12 })
    expect(r.sites).toHaveLength(2)
    expect(r.siteCountByPrimer).toEqual({ oIR: 2 }) // its two sites are real (one per orientation), not four
    expect(r.amplicons.map((a) => a.length)).toEqual([850])
  })

  it('is one primer in the Suggested view\'s own check: 2 sites, the one product (the list\'s "Products" column reads 1), and the pair\'s product is the intended one', () => {
    const sim = simulatePair(T, true, pair, 12)
    expect(sim.result.sites).toHaveLength(2)
    expect(sim.products.map((p) => p.length)).toEqual([850])
    expect(sim.intended?.length).toBe(850)
  })

  it('a pair of two different oligos is as it was: two primers, 2 sites, one product', () => {
    const f = { name: 'oF', sequence: T.slice(1000, 1025) }
    const r = { name: 'oR', sequence: comp(T.slice(2000, 2025)) }
    const two = findRegionPrimerPairs(T, true, [f, r], { start: 1200, end: 1300 }, { mode: 'full', maxProduct: 10000 }).pairs[0]
    expect(primersOfPair(two)).toEqual([f, r])
    const sim = simulatePair(T, true, two, 12)
    expect([sim.result.sites.length, sim.products.length]).toEqual([2, 1])
  })

  it('two oligos of one NAME over two sequences stay two primers, the reverse one marked', () => {
    const f = { name: 'oDC205', sequence: T.slice(1000, 1025) }
    const r = { name: 'oDC205', sequence: comp(T.slice(2000, 2025)) }
    const two = findRegionPrimerPairs(T, true, [f, r], { start: 1200, end: 1300 }, { mode: 'full', maxProduct: 10000 }).pairs[0]
    expect(primersOfPair(two).map((p) => p.name)).toEqual(['oDC205', 'oDC205 (reverse)'])
  })
})

describe('the 3\' match of the header drives the list of pairs', () => {
  const T = randomDna(3000, 11)
  const region = { start: 700, end: 900 }
  const differentFrom = (b: string) => 'ACGT'.split('').find((x) => x !== b)!
  // a primer with a 12-nt 5' tail whose last base does NOT pair with the template, so the matching 3' stretch is exactly `anneal` nt long
  const tailFwd = 'GGATCCGGATC' + differentFrom(T[499])
  const tailRev = 'CTCGAGCTCGA' + differentFrom(comp(T[1416]))
  const mkFwd = (anneal: number) => ({ name: `oF${anneal}`, sequence: tailFwd + T.slice(500, 500 + anneal) })
  const mkRev = (anneal: number) => ({ name: `oR${anneal}`, sequence: tailRev + comp(T.slice(1416 - anneal, 1416)) })

  it('a pair is listed at k exactly when its own check at k finds its product (anneal 12..17 against every k of the header, 10..20)', () => {
    for (const anneal of [12, 13, 14, 15, 16, 17]) {
      const f = mkFwd(anneal)
      const r = mkRev(anneal)
      const independentSize = f.sequence.length + (1416 - anneal - (500 + anneal)) + r.sequence.length // forward oligo + template between the two annealing parts + reverse oligo
      for (let k = 10; k <= 20; k++) {
        const listed = findRegionPrimerPairs(T, true, [f, r], region, pairSearchOptions(k, 'anchored3', 10000)).pairs
        const checked = inSilicoPcr(T, true, [f, r], { k }).amplicons.filter((a) => a.length === independentSize)
        expect(listed.length, `anneal ${anneal}, k ${k}`).toBe(anneal >= k ? 1 : 0)
        expect(checked.length > 0, `anneal ${anneal}, k ${k}: the PCR check`).toBe(anneal >= k)
        if (listed.length) {
          expect(listed[0].length).toBe(independentSize)
          expect(simulatePair(T, true, listed[0], k).intended?.length, `anneal ${anneal}, k ${k}: the pair's own check`).toBe(independentSize)
        }
      }
    }
  })

  it('"Full length only" does not depend on k: the whole oligo has to bind', () => {
    const f = { name: 'oFull', sequence: T.slice(500, 524) }
    const r = { name: 'oRFull', sequence: comp(T.slice(1392, 1416)) }
    for (const k of [10, 15, 20]) expect(findRegionPrimerPairs(T, true, [f, r], region, pairSearchOptions(k, 'full', 10000)).pairs).toHaveLength(1)
  })
})
