// Gaps in the tests of strategies.ts and analysis.ts that the mutation test of the codon core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test
// noticed (the id of dev/whole-app-review/stage2/package6/mutation-test/mutations-codon-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { gcByPosition, changeSummary } from './analysis'
import { ALL_CODONS } from './geneticCode'
import { maxCai, runStrategy } from './strategies'
import { makeUsageTable } from './usageTable'

const uniformTable = () => makeUsageTable(Object.fromEntries(ALL_CODONS.map((c) => [c, 10])), 11)

describe('cod-29: with equal weights and equal counts the first codon in the alphabet is taken', () => {
  it('Leu, Ser and Arg of a table that counts every codon alike come out as CTA, AGC... the alphabetically first synonym of each', () => {
    const t = uniformTable()
    expect(maxCai('L', t).dna).toBe('CTA')
    expect(maxCai('S', t).dna).toBe('AGC')
    expect(maxCai('R', t).dna).toBe('AGA')
  })
})

describe('cod-33: a shortlist of two codons is sampled, not always the first', () => {
  it('uniform top-CAI over the two Lys codons gives both, about half each', () => {
    const r = runStrategy('top_cai', 'K'.repeat(2000), uniformTable(), 5, { wMin: 0, topN: null, uniform: true })
    const codons = r.dna.match(/.{3}/g)!
    const aag = codons.filter((c) => c === 'AAG').length
    expect(aag).toBeGreaterThan(800)
    expect(aag).toBeLessThan(1200)
    expect(codons.length - aag).toBe(codons.filter((c) => c === 'AAA').length)
  })
})

describe('cod-34: the GC of each of the three codon positions', () => {
  it('GCA TTA GAT: first position G T G, second C T A, third A A T', () => {
    const g = gcByPosition('GCATTAGAT')
    expect(g.gc).toBeCloseTo(3 / 9, 12)
    expect(g.gc1).toBeCloseTo(2 / 3, 12)
    expect(g.gc2).toBeCloseTo(1 / 3, 12)
    expect(g.gc3).toBe(0)
    expect(gcByPosition('AAGAAGAAG').gc3).toBe(1)
  })
})

describe('cod-40, cod-41: the codons compared by changeSummary are those both sequences have, and the ones that differ are counted', () => {
  it('a longer or shorter second sequence compares the shorter length, and counts only what differs in it', () => {
    expect(changeSummary('ATGGCT', 'ATGGCTAAA')).toEqual({ codonsCompared: 2, codonsChanged: 0, fractionChanged: 0 })
    expect(changeSummary('ATGGCTAAA', 'ATGGCG')).toEqual({ codonsCompared: 2, codonsChanged: 1, fractionChanged: 0.5 })
  })

  it('three codons of which one differs: 1 changed, not 2 unchanged', () => {
    expect(changeSummary('ATGGCTAAA', 'ATGGCGAAA')).toEqual({ codonsCompared: 3, codonsChanged: 1, fractionChanged: 1 / 3 })
    expect(changeSummary('ATGGCTAAA', 'ATGGCTAAA').codonsChanged).toBe(0)
    expect(changeSummary('', '')).toEqual({ codonsCompared: 0, codonsChanged: 0, fractionChanged: 0 })
  })
})
