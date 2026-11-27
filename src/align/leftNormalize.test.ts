// Left-normalisation must move gaps to their leftmost EQUIVALENT position and change nothing else.
// The two constraints below are the ones the reference implementation states for reads (GATK
// AlignmentUtils.leftAlignIndels): shift into aligned blocks but never into clips, and never past
// another indel. Both are pinned here because breaking either looks locally correct — the first
// version of this module walked a read's trailing end gap and moved its last bases 1750 columns.
import { describe, it, expect } from 'vitest'
import { leftNormalizeGaps } from './leftNormalize'
import { SEQALIGNER_SCORES as SC } from './semiGlobalAffine'

/** Score with end gaps free — the invariant normalisation must preserve exactly. */
function score(refAl: string, qryAl: string): number {
  let first = 0
  while (first < refAl.length && (refAl[first] === '-' || qryAl[first] === '-')) first++
  let last = refAl.length - 1
  while (last >= 0 && (refAl[last] === '-' || qryAl[last] === '-')) last--
  let total = 0
  let inRef = false
  let inQry = false
  for (let i = first; i <= last; i++) {
    const r = refAl[i], q = qryAl[i]
    if (r === '-' && q === '-') continue
    if (r === '-') { total += inRef ? SC.gapExtend : SC.gapOpen; inRef = true; inQry = false }
    else if (q === '-') { total += inQry ? SC.gapExtend : SC.gapOpen; inQry = true; inRef = false }
    else { total += r === q ? SC.match : SC.mismatch; inRef = false; inQry = false }
  }
  return total
}
const ungapped = (s: string) => s.replace(/-/g, '')

describe('leftNormalizeGaps', () => {
  it('moves a deletion to the leftmost equivalent position in a repeat', () => {
    // One AT deleted from TATATATA — GATK's own example of what left alignment must produce.
    const ref = 'CCTATATATAGG'
    const qry = 'CCTATAT--AGG' // the deleted AT written on the right
    const [nRef, nQry] = leftNormalizeGaps(ref, qry)
    expect(nRef).toBe(ref)
    expect(nQry).toBe('CC--TATATAGG')
    expect(score(nRef, nQry)).toBe(score(ref, qry))
  })

  it('leaves an unambiguous indel alone', () => {
    const ref = 'ACGTACGTACGT'
    const qry = 'ACGTA---ACGT'
    const [nRef, nQry] = leftNormalizeGaps(ref, qry)
    expect(nQry).toBe(qry)
    expect(nRef).toBe(ref)
  })

  it('normalises an INSERTION the same way (gap in the reference)', () => {
    const ref = 'CCTATAT--ATAGG'
    const qry = 'CCTATATATATAGG'
    const [nRef] = leftNormalizeGaps(ref, qry)
    expect(nRef).toBe('CC--TATATATAGG')
    expect(score(nRef, qry)).toBe(score(ref, qry))
  })

  it('NEVER shifts a gap into the free end-gap region', () => {
    // The deletion could formally walk left through the homopolymer and out of the covered region,
    // which would turn it into a shorter alignment and CHANGE the score. It must stop.
    const ref = 'GGTGGTTTTTTTG'
    const qry = 'GGT---GTTTTTG'
    const [nRef, nQry] = leftNormalizeGaps(ref, qry)
    expect(score(nRef, nQry)).toBe(score(ref, qry))
    expect(nQry.indexOf('-')).toBeGreaterThan(0) // not pushed onto column 0
  })

  it('does not touch a leading or trailing end gap at all', () => {
    const ref = 'ACGTACGTACGTACGT'
    const qry = '----ACGTACGT----'
    const [nRef, nQry] = leftNormalizeGaps(ref, qry)
    expect(nQry).toBe(qry)
    expect(nRef).toBe(ref)
  })

  it('does not shift one indel past another', () => {
    const ref = 'AAAAAAAAAA'
    const qry = 'A-A-AAAAAA'
    const [, nQry] = leftNormalizeGaps(ref, qry)
    // Both gaps could formally slide left, but the left one blocks the right one; neither may jump.
    expect(ungapped(nQry)).toBe('AAAAAAAA')
    expect(nQry.split('-').length - 1).toBe(2)
  })

  it('preserves both sequences and the score on every case', () => {
    const cases: Array<[string, string]> = [
      ['CCTATATATAGG', 'CCTATAT--AGG'],
      ['GGTGGTTTTTTTG', 'GGT---GTTTTTG'],
      ['ACGTTTTTTACGT', 'ACGTTT---ACGT'],
      ['ACGTACGTACGT', 'ACGTACGTACGT'],
      ['AAAAAAAAAAAA', 'AAAA----AAAA'],
    ]
    for (const [ref, qry] of cases) {
      const [nRef, nQry] = leftNormalizeGaps(ref, qry)
      expect(ungapped(nRef)).toBe(ungapped(ref))
      expect(ungapped(nQry)).toBe(ungapped(qry))
      expect(nRef.length).toBe(ref.length)
      expect(nQry.length).toBe(qry.length)
      expect(score(nRef, nQry)).toBe(score(ref, qry))
    }
  })

  it('is idempotent — normalising twice changes nothing further', () => {
    const ref = 'CCTATATATAGG'
    const qry = 'CCTATAT--AGG'
    const once = leftNormalizeGaps(ref, qry)
    const twice = leftNormalizeGaps(once[0], once[1])
    expect(twice).toEqual(once)
  })
})
