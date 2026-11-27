// "Introduce a site" (whole-app review stage 2, cs1-07) froze the Silent mutations window for seconds on a coding sequence of 3 kb: for every start position and every
// synonymous combination of the codons under it, it scanned the WHOLE rewritten region for the motif (a regular expression tested at every base, on both strands), so
// the work grew with positions x combinations x region length. A motif placed at one position only reads the bases under that position, so the whole-region scan is
// never needed. This file does not pin a TIME (a machine and its load decide that) but the WORK: how often the motif reader (`findMotif`, the one scan of "where does this
// motif lie, on both strands") is called while a proposal list is made, and how many bases it is given. The old search made some 8,000 calls over 600 bases, each over the whole
// region; the real code calls it once per motif, over the region, for the sites that exist already.
// The unit counted was `RegExp.prototype.test` until 27.11.2026, when `findMotif` began to scan with `exec` (commit 48021a1) and the counter saw nothing of the scan any more (review
// finding cst-03); a counter of one regular-expression call cannot follow a change of the call, so the counter is the reader itself.
import { describe, expect, it, vi } from 'vitest'
import { canIntroduceMotif, introduceMotif } from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
import { ALL_CODONS } from '../codon/geneticCode'

vi.mock('../../enzymes/motifSearch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../enzymes/motifSearch')>()
  return { ...original, findMotif: vi.fn(original.findMotif) }
})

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

/** The scans of the motif reader while `f` ran: how often it was called and how many bases it was given in all. Counted, not timed. */
function scans(f: () => void): { calls: number; bases: number } {
  const spy = vi.mocked(findMotif)
  spy.mockClear()
  f()
  return { calls: spy.mock.calls.length, bases: spy.mock.calls.reduce((n, [seq]) => n + seq.length, 0) }
}

const REGION_BASES = 600

describe('the work of "Introduce a site" does not grow with positions x combinations x region length', () => {
  it('control: the counter sees a scan of the motif reader, and counts the bases it is given', () => {
    const sequence = codingSeq(REGION_BASES / 3, 10)
    expect(scans(() => void findMotif(sequence, 'GGTCTC'))).toEqual({ calls: 1, bases: REGION_BASES })
  })

  it('a 600-base CDS and a non-palindromic site: one scan of the region for the sites that exist already, and none for any rewrite', () => {
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 11) }
    let proposals = 0
    const work = scans(() => {
      proposals = introduceMotif(region, 'GGTCTC').length
    })
    expect(proposals).toBeGreaterThan(0) // the measurement made a real list, not an empty one
    // measured on the real code: 1 call over the 600 bases; the old search made one call per position and synonymous combination, each over the whole region
    expect(work.calls).toBeLessThanOrEqual(2)
    expect(work.bases).toBeLessThanOrEqual(2 * REGION_BASES)
  })

  it('the same for a degenerate site on both strands and with several sites asked in turn (the window does this for every chip)', () => {
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 12) }
    const sites = ['GGATCC', 'GGTCTC', 'RGATCY', 'GCGGCCGC', 'ACNNNNGTAYC']
    const work = scans(() => {
      for (const site of sites) introduceMotif(region, site)
    })
    // measured: one scan of the region per site
    expect(work.calls).toBeLessThanOrEqual(2 * sites.length)
    expect(work.bases).toBeLessThanOrEqual(2 * sites.length * REGION_BASES)
  })

  it('the number of scans does not depend on the length of the region: three times the bases, the same number of calls', () => {
    const calls = (codons: number) => scans(() => void introduceMotif({ offset: 0, sequence: codingSeq(codons, 14) }, 'GGTCTC')).calls
    const short = calls(60)
    const long = calls(180)
    expect(short).toBeGreaterThanOrEqual(1)
    expect(long).toBe(short)
  })

  it('the picker\'s "can this site be created here?" for a site that cannot (every start position is tried) scans nothing for any rewrite', () => {
    // Trp and Met have one codon each: no start position of this motif can be satisfied, so the whole region is gone through
    const region = { offset: 0, sequence: codingSeq(REGION_BASES / 3, 13) }
    let can = true
    const work = scans(() => {
      can = canIntroduceMotif(region, 'TGGATGTGGATG')
    })
    expect(can).toBe(false)
    // measured: no scan at all (the question is answered per codon); one scan of the region would still be no growth
    expect(work.calls).toBeLessThanOrEqual(1)
    expect(work.bases).toBeLessThanOrEqual(REGION_BASES)
  })
})
