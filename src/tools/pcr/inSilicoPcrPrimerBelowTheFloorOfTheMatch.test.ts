// A primer shorter than the floor of the exact 3' match is not analysed (review finding pcr1-10). It used to be matched over its WHOLE length (the match was lowered to
// the primer's length), so "GGATCC" on an 8.7 kb circle gave every chance occurrence of the six bases as a binding site, and the two sites and one product of two real
// primers became ten sites and twenty-five products.
import { describe, expect, it } from 'vitest'
import { inSilicoPcr, MATCH_K_MIN } from './inSilicoPcr'
import { MATCH_K_MIN as MATCH_K_MIN_OF_THE_WINDOW } from './pcrWorkbench'
import { mulberry32 } from '../codon/rng'
import { rc } from '../cloning/cloningTestSequences'

const T = (() => {
  const r = mulberry32(3)
  return Array.from({ length: 8700 }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
})()
const real = [
  { name: 'oF', sequence: T.slice(1000, 1024) },
  { name: 'oR', sequence: rc(T.slice(3000, 3024)) },
]

describe('a primer below the floor of the 3\' match', () => {
  it('the window and the engine have ONE floor, 10 nt', () => {
    expect(MATCH_K_MIN).toBe(10)
    expect(MATCH_K_MIN_OF_THE_WINDOW).toBe(MATCH_K_MIN)
  })

  it('is not placed: no binding site, no product, and it is named in shortPrimers; the other primers are analysed as before', () => {
    const base = inSilicoPcr(T, true, real, { k: 12 })
    expect([base.sites.length, base.amplicons.length]).toEqual([2, 1])
    for (const [name, sequence] of [['GGATCC', 'GGATCC'], ['adapter8', 'ACGTACGT'], ['nine', T.slice(2000, 2009)]]) {
      const r = inSilicoPcr(T, true, [...real, { name, sequence }], { k: 12 })
      expect(r.sites.filter((s) => s.primer === name), name).toEqual([])
      expect(r.shortPrimers, name).toEqual([name])
      expect([r.sites.length, r.amplicons.length], name).toEqual([2, 1])
    }
  })

  it('a primer of exactly the floor is analysed over its whole length, like any other', () => {
    const r = inSilicoPcr(T, true, [{ name: 'p10', sequence: T.slice(2000, 2010) }], { k: 12 })
    expect(r.shortPrimers).toEqual([])
    expect(r.sites.length).toBeGreaterThanOrEqual(1)
  })

  it('a caller that asks for a match below the floor itself (a test on a tiny template) is not held to it', () => {
    const r = inSilicoPcr('AAAAAAAAAAGGGGGGGGGG', true, [{ name: 'f', sequence: 'GGGGGG' }, { name: 'r', sequence: 'TTTTT' }], { k: 5 })
    expect(r.shortPrimers).toEqual([])
    expect(r.amplicons.length).toBeGreaterThan(0)
  })

  it('degenerate and short are told apart', () => {
    const r = inSilicoPcr(T, true, [{ name: 'deg', sequence: 'ACGTRCGTACGTACGTACGT' }, { name: 'short', sequence: 'ACGTACGT' }], { k: 12 })
    expect(r.degeneratePrimers).toEqual(['deg'])
    expect(r.shortPrimers).toEqual(['short'])
  })
})
