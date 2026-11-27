// Gaps in the tests of avoidMotifs.ts and codingWindow.ts that the mutation test of the codon core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test
// noticed (the id of dev/whole-app-review/stage2/package6/mutation-test/mutations-codon-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { AVOID_MOTIFS_KEY, isValidMotif, loadAvoidMotifs } from './avoidMotifs'
import { codingReadOfSelection } from './codingWindow'

describe('cod-44: U is a base of a motif', () => {
  it('four specific bases with U among them are enough, three are not: UUUU and AUUU are motifs, UUU is not', () => {
    expect(isValidMotif('UUUU')).toBe(true)
    expect(isValidMotif('AUUU')).toBe(true)
    expect(isValidMotif('UUU')).toBe(false)
    expect(isValidMotif('NUUU')).toBe(false)
  })
})

describe('cod-48: a motif that was stored in lower case comes back in upper case', () => {
  it('"ggtctc" in the store is GGTCTC in the list, with its label', () => {
    const store = new Map<string, string>([[AVOID_MOTIFS_KEY, JSON.stringify([{ motif: 'ggtctc', label: 'BsaI', fromEnzyme: true }])]])
    const list = loadAvoidMotifs({ getItem: (k) => store.get(k) ?? null, setItem: () => undefined })
    expect(list).toEqual([{ motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true }])
  })
})

describe('cod-49: of two CDS that the selection covers equally the one that comes first in the order of the frames is read', () => {
  it('two CDS of one range: the first by name (A before B), whichever was listed first', () => {
    const sequence = 'ATG' + 'GCT'.repeat(98) + 'TAA' // 300 bases
    const cdsA = { id: 'a', name: 'A_cds', type: 'CDS', start: 0, end: 299, strand: 1 }
    const cdsB = { id: 'b', name: 'B_cds', type: 'CDS', start: 0, end: 299, strand: 1 }
    const selection = { start: 30, end: 89 }
    expect(codingReadOfSelection(sequence, selection, { a: cdsA, b: cdsB })?.coding.frame.featureName).toBe('A_cds')
    expect(codingReadOfSelection(sequence, selection, { b: cdsB, a: cdsA })?.coding.frame.featureName).toBe('A_cds')
  })
})
