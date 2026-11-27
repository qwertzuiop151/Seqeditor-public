// `canIntroduceMotif` is a FAST predicate that decides which enzymes the picker offers, while the
// exhaustive search (introduceMotifExhaustiveSearchReference.ts: every combination of synonymous codons at every position,
// the whole region scanned for each) is the slow one that `introduceMotif` used to be. They must agree on every
// case: a predicate that says "no" where the search would have found something hides a usable enzyme,
// and one that says "yes" where the search finds nothing offers a dead end.
//
// So this file does not test the predicate against my expectations — it tests it against the search. (`introduceMotif` is
// fast since cs1-07 and shares the per-codon choice with the predicate, so it is no longer an independent judge of it.)
import { describe, expect, it } from 'vitest'
import { canIntroduceMotif, type CodingRegion } from './silentMutation'
import { referenceIntroduceMotif as introduceMotif } from './introduceMotifExhaustiveSearchReference'
import { ALL_CODONS } from '../codon/geneticCode'

const region = (seq: string): CodingRegion => ({ offset: 0, sequence: seq })

/** Deterministic pseudo-random coding sequences — no Math.random, so a failure is reproducible. */
function codingSeq(n: number, seed: number): string {
  let x = seed >>> 0
  const next = () => {
    x = (x * 1664525 + 1013904223) >>> 0
    return x / 0x100000000
  }
  let out = ''
  for (let i = 0; i < n; i++) out += ALL_CODONS[Math.floor(next() * ALL_CODONS.length)]
  return out
}

const SITES = ['GAATTC', 'GGATCC', 'AAGCTT', 'GTCGAC', 'CTGCAG', 'GGTCTC', 'GAAGAC', 'CATATG', 'GCGGCCGC']

describe('canIntroduceMotif agrees with introduceMotif', () => {
  // 20 x 9 = 180 comparisons. The sample is bounded by the SLOW side: introduceMotif enumerates
  // synonymous combinations at every position, and 40 x 24 codons timed out at 5 s in the full run
  // (measured, not assumed). Kept deliberately visible in the title rather than quietly shrunk.
  it('over 20 random coding sequences × 9 real sites (180 comparisons)', () => {
    const disagreements: string[] = []
    for (let s = 0; s < 20; s++) {
      const r = region(codingSeq(16, 1000 + s))
      for (const site of SITES) {
        const fast = canIntroduceMotif(r, site)
        const slow = introduceMotif(r, site).length > 0
        if (fast !== slow) disagreements.push(`seed ${s} ${site}: predicate ${fast}, search ${slow}`)
      }
    }
    expect(disagreements).toEqual([])
  })

  it('also agrees inside a WINDOW, which is what the picker actually uses', () => {
    const disagreements: string[] = []
    for (let s = 0; s < 12; s++) {
      const r = region(codingSeq(20, 7000 + s))
      const window = { from: 12, to: 47 }
      for (const site of SITES) {
        const fast = canIntroduceMotif(r, site, window)
        const slow = introduceMotif(r, site, 50, window).length > 0
        if (fast !== slow) disagreements.push(`seed ${s} ${site}: predicate ${fast}, search ${slow}`)
      }
    }
    expect(disagreements).toEqual([])
  })

  it('says no where the protein forbids it — Met and Trp have one codon each', () => {
    const r = region('ATGTGGATGTGGATGTGG')
    for (const site of SITES) expect(canIntroduceMotif(r, site)).toBe(false)
  })

  it('says yes for a site that is one synonymous base away', () => {
    // GAG TTT = Glu-Phe; GAA TTC is the same protein and is EcoRI.
    expect(canIntroduceMotif(region('ATGGAGTTTAAA'), 'GAATTC')).toBe(true)
  })

  it('handles a non-palindromic site on either strand', () => {
    // BsaI GGTCTC / its complement GAGACC — introducing either is introducing the site.
    const r = region(codingSeq(20, 42))
    expect(canIntroduceMotif(r, 'GGTCTC')).toBe(introduceMotif(r, 'GGTCTC').length > 0)
  })

  it('is fast enough to screen the whole enzyme list while typing', () => {
    // The reason the predicate exists at all: the picker runs it for every enzyme on every keystroke.
    const r = region(codingSeq(400, 5)) // 1200 bp
    const started = performance.now()
    for (let i = 0; i < 353; i++) canIntroduceMotif(r, SITES[i % SITES.length])
    const ms = performance.now() - started
    // Generous bound — the point is "not seconds", not a precise number on this machine.
    expect(ms).toBeLessThan(3000)
  })
})
