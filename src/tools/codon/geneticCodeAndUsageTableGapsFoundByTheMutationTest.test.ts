// Gaps in the tests of geneticCode.ts and usageTable.ts that the mutation test of the codon core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test
// noticed (the id of dev/whole-app-review/stage2/package6/mutation-test/mutations-codon-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { splitCodons, translate } from './geneticCode'
import { cai, loadTableTsv, makeUsageTable, weights } from './usageTable'

describe('cod-60: a trailing one or two bases are no codon', () => {
  it('splitCodons keeps them as the remainder, translate ignores them', () => {
    expect(splitCodons('ATGGCTAA')).toEqual({ codons: ['ATG', 'GCT'], remainder: 'AA' })
    expect(splitCodons('ATGGCTA')).toEqual({ codons: ['ATG', 'GCT'], remainder: 'A' })
    expect(splitCodons('ATGGCT')).toEqual({ codons: ['ATG', 'GCT'], remainder: '' })
    expect(translate('ATGGCTAA')).toBe('MA')
  })
})

describe('cod-62, cod-63: the CAI counts the codons of the amino acids that have a choice', () => {
  const t = makeUsageTable({ GCT: 6, GCC: 3, GCA: 1, GCG: 0, ATG: 10, TGG: 4, TAA: 5 }, 11)

  it('Met, Trp, stops and unknown codons are left out of the mean, as they are of the codons the strategy chooses between', () => {
    const only = cai(t, 'GCC')
    expect(only).not.toBeNull()
    expect(only).toBeCloseTo(0.5, 12) // GCC is 3 of the best 6
    for (const extra of ['ATG', 'TGG', 'TAA', 'NNN']) expect(cai(t, 'GCC' + extra), extra).toBeCloseTo(0.5, 12)
  })

  it('one counted codon is a CAI, none is null', () => {
    expect(cai(t, 'GCT')).toBeCloseTo(1, 12)
    expect(cai(t, 'ATGTGGTAA')).toBeNull()
    expect(cai(t, '')).toBeNull()
  })
})

describe('cod-64: an amino acid that the table has no counts for is neutral, one that has counts but not for this codon is at the floor', () => {
  it('weights: Phe without any count: both codons 1; Ala with GCG never seen: GCG at the weight floor', () => {
    const t = makeUsageTable({ GCT: 6, GCC: 3, GCA: 1, GCG: 0 }, 11)
    const w = weights(t)
    expect(w.TTT).toBe(1)
    expect(w.TTC).toBe(1)
    expect(w.GCG).toBe(t.weightFloor)
    expect(w.GCT).toBe(1)
    expect(w.GCC).toBeCloseTo(0.5, 12)
  })
})

describe('cod-65: a table in text form has the count in its third column', () => {
  it('"codon, amino acid, count" per line; a comment, the header and a line without a number are left out; RNA spelling is read as DNA', () => {
    const text = ['# usage of a species', 'codon\taa\tcount', 'GCT\tA\t42', 'GCU\tA\t8', 'GCC\tA\tabc', 'TTT\tF\t7'].join('\n')
    const t = loadTableTsv(text, 11)
    expect(t.counts.GCT).toBe(8) // GCU is the same codon, the later line wins
    expect(t.counts.GCC).toBe(0)
    expect(t.counts.TTT).toBe(7)
    expect(t.provenance.source).toBe('custom TSV')
  })
})

describe('cod-66: counts are whole numbers, rounded down, never below zero', () => {
  it('2.7 counts as 2, a negative count as 0, a missing codon as 0', () => {
    const t = makeUsageTable({ GCT: 2.7, GCC: -3 }, 11)
    expect(t.counts.GCT).toBe(2)
    expect(t.counts.GCC).toBe(0)
    expect(t.counts.GCA).toBe(0)
  })
})
