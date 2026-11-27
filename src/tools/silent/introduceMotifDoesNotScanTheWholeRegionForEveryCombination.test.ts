// "Introduce a site" (whole-app review stage 2, cs1-07) froze the Silent mutations window for seconds on a coding sequence of 3 kb: for every start position and every
// synonymous combination of the codons under it, it scanned the WHOLE rewritten region for the motif (a regular expression tested at every base, on both strands), so
// the work grew with positions x combinations x region length. A motif placed at one position only reads the bases under that position, so the whole-region scan is
// never needed. This file does not pin a TIME (a machine and its load decide that) but the WORK: how often a regular expression is tested while a proposal list is made.
// The old search needed some 10 million tests for 600 bases; the bound below is a few thousand, the single scan for sites that exist already included.
import { describe, expect, it } from 'vitest'
import { canIntroduceMotif, introduceMotif } from './silentMutation'
import { ALL_CODONS } from '../codon/geneticCode'

function codingSeq(codons: number, seed: number): string {
  let x = seed >>> 0
  const next = () => {
    x = (x * 1664525 + 1013904223) >>> 0
    return x / 0x100000000
  }
  let out = ''
  for (let i = 0; i < codons; i++) out += ALL_CODONS[Math.floor(next() * ALL_CODONS.length)]
  return out
}

/** How many times a regular expression was TESTED while `f` ran: the unit of the old cost (one test per base per candidate rewrite). Counted, not recorded: the old search made millions. */
function regexTests(f: () => void): number {
  const original = RegExp.prototype.test
  let calls = 0
  RegExp.prototype.test = function (this: RegExp, s: string) {
    calls++
    return original.call(this, s)
  }
  try {
    f()
  } finally {
    RegExp.prototype.test = original
  }
  return calls
}

const REGION_BASES = 600

describe('the work of "Introduce a site" does not grow with positions x combinations x region length', () => {
  it('a 600-base CDS and a non-palindromic site: a few thousand regular-expression tests, not millions', () => {
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 11) }
    let proposals = 0
    const tests = regexTests(() => {
      proposals = introduceMotif(region, 'GGTCTC').length
    })
    expect(proposals).toBeGreaterThan(0) // the measurement made a real list, not an empty one
    // one scan of the region for sites that exist already (both strands) is allowed; everything else is looked up per codon
    expect(tests).toBeLessThanOrEqual(8 * REGION_BASES)
  })

  it('the same for a degenerate site on both strands and with several sites asked in turn (the window does this for every chip)', () => {
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 12) }
    const tests = regexTests(() => {
      for (const site of ['GGATCC', 'GGTCTC', 'RGATCY', 'GCGGCCGC', 'ACNNNNGTAYC']) introduceMotif(region, site)
    })
    expect(tests).toBeLessThanOrEqual(5 * 8 * REGION_BASES)
  })

  it('the picker\'s "can this site be created here?" for a site that cannot (every start position is tried) does not build a regular expression per synonym and base', () => {
    // Trp and Met have one codon each: no start position of this motif can be satisfied, so the whole region is gone through
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 13) }
    let can = true
    const tests = regexTests(() => {
      can = canIntroduceMotif(region, 'TGGATGTGGATG')
    })
    expect(can).toBe(false)
    expect(tests).toBeLessThanOrEqual(2 * REGION_BASES)
  })
})
