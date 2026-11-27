// Primer pairs whose PCR product contains a selected region: the pairing rule, the ranking, and the simulation each pair carries.
// The central check is an ORACLE written without the code under test: for random constructs and primers planted at known places, the
// set of pairs whose product covers every base of the region is counted by walking the product base by base.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { findRegionPrimerPairs, primerLabel, productContainsRegion, simulatePair } from './primersForRegion'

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

describe('a pair whose product contains the region', () => {
  const T = dna(3000, 7)
  const fwd = { name: 'oF', sequence: T.slice(100, 122) }
  const rev = { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }

  it('is found, its size is the product from the first base of the forward primer to the first base of the reverse primer, and the simulation agrees', () => {
    const res = findRegionPrimerPairs(T, true, [fwd, rev], { start: 1000, end: 1500 }, opts)
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].length).toBe(2000) // 100 .. 2099
    const sim = simulatePair(T, true, res.pairs[0])
    expect(sim.intended?.length).toBe(2000)
    expect(sim.products).toHaveLength(1)
  })

  it('needs the product to reach the first and the last base of the region', () => {
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 99, end: 1500 }, opts).pairs).toHaveLength(0) // one base before the primer
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 100, end: 2099 }, opts).pairs).toHaveLength(1) // exactly the product
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 100, end: 2100 }, opts).pairs).toHaveLength(0) // one base after it
  })

  it('accepts primers that lie inside the region (a primer at the edge of a gene amplifies that gene)', () => {
    // region 100..2099 holds both primers completely
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 100, end: 2099 }, opts).pairs[0].length).toBe(2000)
  })

  it('does not list a product above the largest size', () => {
    expect(findRegionPrimerPairs(T, true, [fwd, rev], { start: 1000, end: 1500 }, { ...opts, maxProduct: 1999 }).pairs).toHaveLength(0)
  })
})

describe('ranking and names', () => {
  const T = dna(3000, 11)
  const f = { name: 'oF', sequence: T.slice(100, 122) }
  const rNear = { name: 'rNear', sequence: revComp(T.slice(1700, 1722)) }
  const rFar = { name: 'rFar', sequence: revComp(T.slice(2478, 2500)) }

  it('lists the smallest product first', () => {
    const res = findRegionPrimerPairs(T, true, [f, rFar, rNear], { start: 1000, end: 1500 }, opts)
    expect(res.pairs.map((p) => p.length)).toEqual([1622, 2400])
    expect(res.pairs.map((p) => primerLabel(p.rev))).toEqual(['rNear', 'rFar'])
  })

  it('treats oligos with the same sequence as ONE primer that carries all its names', () => {
    const twin = { name: 'oF_reorder', sequence: f.sequence }
    const res = findRegionPrimerPairs(T, true, [f, twin, rNear], { start: 1000, end: 1500 }, opts)
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].fwd.names).toEqual(['oF', 'oF_reorder'])
    expect(primerLabel(res.pairs[0].fwd)).toBe('oF / oF_reorder')
    expect(res.considered).toBe(2)
  })

  it('reports a primer with an ambiguous base instead of leaving it out in silence', () => {
    const res = findRegionPrimerPairs(T, true, [f, rNear, { name: 'oN', sequence: 'ACGTACGTNNACGTACGTAC' }], { start: 1000, end: 1500 }, opts)
    expect(res.degenerate).toEqual(['oN'])
    expect(res.pairs).toHaveLength(1)
  })
})

describe('the whole PCR of a pair', () => {
  const T = dna(3000, 7)
  const pair = findRegionPrimerPairs(T, true, [{ name: 'oF', sequence: T.slice(100, 122) }, { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }], { start: 1000, end: 1500 }, opts).pairs[0]

  it('hands over the PCR check\'s own result: sites and products, at the 3\' match length that was asked for', () => {
    const a = simulatePair(T, true, pair)
    expect(a.result.k).toBe(12)
    expect(a.result.amplicons).toEqual(a.products)
    expect(a.result.sites.length).toBeGreaterThanOrEqual(2) // the forward and the reverse site
    expect(a.result.templateLen).toBe(3000)
    // the real names, not placeholders: they stand in the PCR check's tables and on its gel
    expect(a.products[0].fwdPrimer).toBe('oF')
    expect(a.products[0].revPrimer).toBe('oR')
    expect(Object.keys(a.result.siteCountByPrimer).sort()).toEqual(['oF', 'oR'])
    expect(simulatePair(T, true, pair, 20).result.k).toBe(20)
  })
})

describe('a 5\' tail', () => {
  const T = dna(3000, 13)
  const tail = 'GGATCCGGATCC'
  const fTail = { name: 'oFt', sequence: tail + T.slice(100, 122) }
  const r = { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }

  it('is found only when the 3\' anchored mode is chosen, and it adds to the size but never to what the product contains', () => {
    expect(findRegionPrimerPairs(T, true, [fTail, r], { start: 1000, end: 1500 }, { ...opts, mode: 'full' }).pairs).toHaveLength(0)
    const res = findRegionPrimerPairs(T, true, [fTail, r], { start: 1000, end: 1500 }, { ...opts, mode: 'anchored3' })
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].length).toBe(2012) // 12 nt of tail on top of the 2000 bp the template gives
    expect(simulatePair(T, true, res.pairs[0]).intended?.length).toBe(2012)
    // the tail is not template: a region that starts inside the tail's span on the construct is not covered
    expect(findRegionPrimerPairs(T, true, [fTail, r], { start: 95, end: 1500 }, { ...opts, mode: 'anchored3' }).pairs).toHaveLength(0)
  })
})

describe('across the origin (the origin of a selection must never change the outcome)', () => {
  const T = dna(1000, 17)
  const f = { name: 'oF', sequence: T.slice(900, 922) }
  const r = { name: 'oR', sequence: revComp(T.slice(100, 122)) }

  it('finds a pair whose product spans the origin for a region that spans it too', () => {
    const res = findRegionPrimerPairs(T, true, [f, r], { start: 950, end: 49 }, opts)
    expect(res.pairs).toHaveLength(1)
    expect(res.pairs[0].length).toBe(222) // 900..999 and 0..121
    expect(simulatePair(T, true, res.pairs[0]).intended?.length).toBe(222)
  })

  it('finds the same pair for a region that does not span it, and not for a region the product does not cover', () => {
    expect(findRegionPrimerPairs(T, true, [f, r], { start: 20, end: 60 }, opts).pairs).toHaveLength(1)
    expect(findRegionPrimerPairs(T, true, [f, r], { start: 500, end: 600 }, opts).pairs).toHaveLength(0)
  })

  it('on a linear construct the same two primers make no product at all', () => {
    expect(findRegionPrimerPairs(T, false, [f, r], { start: 950, end: 49 }, opts).pairs).toHaveLength(0)
    expect(findRegionPrimerPairs(T, false, [f, r], { start: 20, end: 60 }, opts).pairs).toHaveLength(0)
  })
})

describe('against an oracle that walks the product base by base', () => {
  // every primer is an exact piece of the construct at a PLANTED place; the pairs the module may list are those whose product, walked
  // from the first base of the forward piece to the last base of the reverse piece, covers every base of the region
  for (const circular of [true, false]) {
    it(`agrees on 60 random ${circular ? 'circular' : 'linear'} constructs`, () => {
      const rnd = mulberry(circular ? 101 : 202)
      for (let round = 0; round < 60; round++) {
        const N = 500 + Math.floor(rnd() * 400)
        const T = dna(N, 1000 + round + (circular ? 0 : 5000))
        const planted: { name: string; start: number; len: number; forward: boolean; sequence: string }[] = []
        for (let i = 0; i < 14; i++) {
          const len = 18 + Math.floor(rnd() * 8)
          const start = Math.floor(rnd() * (circular ? N : N - len))
          const piece = Array.from({ length: len }, (_, k) => T[(start + k) % N]).join('')
          const forward = rnd() < 0.5
          planted.push({ name: `p${i}`, start, len, forward, sequence: forward ? piece : revComp(piece) })
        }
        const rs = Math.floor(rnd() * N)
        const rl = 30 + Math.floor(rnd() * 150)
        const region = circular || rs + rl <= N ? { start: rs, end: (rs + rl - 1) % N } : { start: rs, end: N - 1 }
        const regionBases = new Set<number>()
        for (let k = 0; k < (region.start <= region.end ? region.end - region.start + 1 : N - region.start + region.end + 1); k++) regionBases.add((region.start + k) % N)

        const expected = new Set<string>()
        for (const f of planted.filter((p) => p.forward)) {
          for (const r of planted.filter((p) => !p.forward)) {
            const fEnd = f.start + f.len - 1
            const raw = r.start - fEnd // how far the reverse primer's 3' base lies behind the forward primer's 3' base
            if (!circular && raw < 0) continue // linear: the 3' ends have crossed, no product
            const arc = circular ? ((raw % N) + N) % N : raw
            const productLen = arc + f.len + r.len - 1
            // the product walked by hand: which template bases does it copy?
            const covered = new Set<number>()
            for (let k = 0; k < productLen; k++) covered.add((f.start + k) % N)
            if ([...regionBases].every((b) => covered.has(b))) expected.add(`${f.name}|${r.name}`)
          }
        }

        const got = findRegionPrimerPairs(T, circular, planted.map((p) => ({ name: p.name, sequence: p.sequence })), region, { mode: 'full', maxProduct: 1e9 })
        // a planted piece can bind a second time by chance only with probability ~ 4^-18, but two pieces can be identical: group by name
        const gotKeys = new Set(got.pairs.map((p) => `${p.fwd.names[0]}|${p.rev.names[0]}`))
        const sameSeq = (a: string, b: string) => planted.find((x) => x.name === a)!.sequence === planted.find((x) => x.name === b)!.sequence
        for (const k of expected) {
          const [a, b] = k.split('|')
          const present = got.pairs.some((p) => p.fwd.names.includes(a) && p.rev.names.includes(b))
          expect(present, `round ${round} ${circular ? 'circ' : 'lin'} missing ${k}`).toBe(true)
        }
        for (const k of gotKeys) {
          const [a, b] = k.split('|')
          const explained = [...expected].some((e) => {
            const [x, y] = e.split('|')
            return sameSeq(x, a) && sameSeq(y, b)
          })
          expect(explained, `round ${round} ${circular ? 'circ' : 'lin'} extra ${k}`).toBe(true)
        }
        // every pair carries the size its simulation gives
        for (const p of got.pairs.slice(0, 5)) expect(simulatePair(T, circular, p).intended?.length, `round ${round} size`).toBe(p.length)
        // and the list is ordered by size
        expect(got.pairs.map((p) => p.length)).toEqual([...got.pairs.map((p) => p.length)].sort((x, y) => x - y))
      }
    })
  }

  it('productContainsRegion reads the same rule for a single pair', () => {
    const hit = (start: number, len: number, forward: boolean) => ({ name: 'x', start, end: (start + len - 1) % 1000, strand: forward ? (1 as const) : (-1 as const), forward, matchLen: len, oligoLen: len })
    expect(productContainsRegion(hit(900, 22, true), hit(100, 22, false), { start: 950, end: 49 }, 1000, true)).toBe(true)
    expect(productContainsRegion(hit(900, 22, true), hit(100, 22, false), { start: 500, end: 600 }, 1000, true)).toBe(false)
  })
})
