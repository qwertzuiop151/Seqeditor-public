// Gaps in the tests of silentMutation.ts that the mutation test of the silent core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the
// id of dev/whole-app-review/stage2/package6/mutation-test/mutations-silent-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { adjustGc, applyProposals, removeMotif } from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
describe('sil-13, sil-14: a site of another listed motif that the rewrite creates on the very edge of the rewritten codons is seen', () => {
  it('sil-13: the site ends on the FIRST base of the first rewritten codon (GGA + T from TTA): the cheapest rewrite TTA is refused, CTT is taken', () => {
    // region GGA CTA GCT; the site to remove is CTAG (CTA + the G of GCT); TTA would destroy it and make GGAT, which is on the list
    const proposals = removeMotif({ offset: 0, sequence: 'GGACTAGCT' }, 'CTAG', undefined, ['GGAT'])
    expect(proposals).toHaveLength(1)
    expect(proposals[0].codonChanges.map((c) => `${c.from}>${c.to}`)).toEqual(['CTA>CTT'])
    // without the listed motif the cheapest rewrite is the first one in the genetic code's order, TTA
    expect(removeMotif({ offset: 0, sequence: 'GGACTAGCT' }, 'CTAG')[0].codonChanges.map((c) => `${c.from}>${c.to}`)).toEqual(['CTA>TTA'])
  })

  it('sil-14: the site STARTS on the last base of the last rewritten codon (C of GCC + GAA): the cheapest rewrite GCC is refused, GCA is taken', () => {
    // region ATG GCT GAA; the site to remove is GGCT (the G of ATG + GCT); GCC would destroy it and make CGAA, which is on the list
    const proposals = removeMotif({ offset: 0, sequence: 'ATGGCTGAA' }, 'GGCT', undefined, ['CGAA'])
    expect(proposals).toHaveLength(1)
    expect(proposals[0].codonChanges.map((c) => `${c.from}>${c.to}`)).toEqual(['GCT>GCA'])
    expect(removeMotif({ offset: 0, sequence: 'ATGGCTGAA' }, 'GGCT')[0].codonChanges.map((c) => `${c.from}>${c.to}`)).toEqual(['GCT>GCC'])
  })
})

describe('sil-33, sil-34, sil-35: adjust GC takes the swap that lands exactly on the target, the most efficient one, and the first of equals', () => {
  const sequence = 'TTATTATTA' // three Leu codons, no G/C

  it('sil-33: a swap that gains exactly the GC that is wanted is taken (3 Lys codons AAA, target 1 of 9 bases)', () => {
    const plan = adjustGc({ offset: 0, sequence: 'AAAAAAAAA' }, 1 / 9)
    expect(plan.proposals).toHaveLength(1)
    expect(plan.short).toBe(false)
    expect(plan.gcAfter).toBeCloseTo(1 / 9, 12)
  })

  it('sil-34, sil-35: of the swaps that gain one G/C the one that changes ONE base is taken (TTA > TTG, not TTA > CTT), the first codon first', () => {
    const plan = adjustGc({ offset: 0, sequence }, 1 / 9)
    expect(plan.proposals).toHaveLength(1)
    expect(plan.proposals[0].codonIndices).toEqual([0])
    expect(plan.proposals[0].codonChanges.map((c) => `${c.from}>${c.to}`)).toEqual(['TTA>TTG'])
    expect(plan.proposals[0].changedBases).toBe(1)
  })
})

describe('sil-36: a target that the protein does not allow is reported as short when the GC misses it by more than half a percent', () => {
  it('7 Met codons (fixed) and 3 Lys codons: the GC cannot get above 10 of 30 bases, a target of 0.35 is missed by 0.017: short', () => {
    const plan = adjustGc({ offset: 0, sequence: 'ATG'.repeat(7) + 'AAA'.repeat(3) }, 0.35)
    expect(plan.gcAfter).toBeCloseTo(10 / 30, 12)
    expect(plan.short).toBe(true)
    expect(adjustGc({ offset: 0, sequence: 'ATG'.repeat(7) + 'AAA'.repeat(3) }, 10 / 30).short).toBe(false)
  })
})

describe('sil-37: an edit just past the end of the region is not written', () => {
  const edit = (position: number) => ({ codonIndices: [0], edits: [{ position, from: 'A', to: 'G' }], codonChanges: [], changedBases: 1, siteStart: 0, siteEnd: 0, strand: '+' as const })

  it('the last base of the region is written, the base after it is not, and the string keeps its length', () => {
    const region = { offset: 10, sequence: 'ATGGCT' }
    expect(applyProposals(region, [edit(15)])).toBe('ATGGCG')
    expect(applyProposals(region, [edit(16)])).toBe('ATGGCT')
    expect(applyProposals(region, [edit(9)])).toBe('ATGGCT')
  })
})

describe('sil-16: a removal that destroys the site but makes another one is no removal', () => {
  // found by running the removal on random constructs against the fault: the cheapest rewrite of the site's codons makes a new site of the same motif, so the number of sites does not fall
  const cases: Array<{ seq: string; motif: string; expected: string[][] }> = [
    { seq: 'TACAAGATTCACAAAGATGTTTATGCTACTTTT', motif: 'AAAG', expected: [['AAA>AAG'], ['ACT>ACA']] },
    { seq: 'GAGAAACACCCTTTCGATCATCAC', motif: 'TTTC', expected: [['AAA>AAG'], ['TTC>TTT']] },
    { seq: 'CCAGGAAAAGTTGAAGCCTACCCATTTGCTATC', motif: 'CAGG', expected: [['CCA>CCC']] },
  ]

  it.each(cases)('$motif in $seq: the proposals, and each of them leaves fewer sites than there were', ({ seq, motif, expected }) => {
    const region = { offset: 0, sequence: seq }
    const proposals = removeMotif(region, motif)
    expect(proposals.map((p) => p.codonChanges.map((c) => `${c.from}>${c.to}`))).toEqual(expected)
    const before = findMotif(seq, motif).length
    for (const p of proposals) expect(findMotif(applyProposals(region, [p]), motif).length, `${p.codonChanges[0].from}>${p.codonChanges[0].to}`).toBeLessThan(before)
  })
})
