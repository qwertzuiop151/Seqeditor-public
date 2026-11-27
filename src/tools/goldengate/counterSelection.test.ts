// A slot that holds a counter-selection gene is a placeholder (an empty vector), recognised from the
// protein, so a re-coded copy and an unannotated plasmid are found as well.
import { describe, expect, it } from 'vitest'
import { synonymousCodons } from '../codon/geneticCode'
import { revComp } from '../../util/dna'
import { COUNTER_SELECTION_MARKERS, MAX_SLOT_BP, counterSelectionIn } from './counterSelection'
import { filler } from './syntheticParts'

const protein = (name: string) => COUNTER_SELECTION_MARKERS.find((m) => m.name === name)!.protein
/** Back-translate with the first or the last synonymous codon: two different spellings of one protein. */
const backTranslate = (p: string, pick: 'first' | 'last'): string =>
  [...p].map((aa) => synonymousCodons(aa)[pick === 'first' ? 0 : synonymousCodons(aa).length - 1]).join('')

describe('counter-selection markers', () => {
  it('carries the two reference proteins at their known lengths', () => {
    expect(protein('ccdB')).toHaveLength(101)
    expect(protein('ccdB').startsWith('MQFKVYTYKRESRYRL')).toBe(true)
    expect(protein('sacB')).toHaveLength(473)
  })

  it('finds ccdB in two different spellings and on either strand', () => {
    for (const pick of ['first', 'last'] as const) {
      const dna = filler(150, 1) + backTranslate(protein('ccdB'), pick) + filler(150, 2)
      expect(counterSelectionIn(dna)).toEqual(['ccdB'])
      expect(counterSelectionIn(revComp(dna))).toEqual(['ccdB'])
    }
  })

  it('finds a truncated sacB (two thirds) but not a stub of it', () => {
    expect(counterSelectionIn(backTranslate(protein('sacB').slice(0, 330), 'first'))).toEqual(['sacB'])
    expect(counterSelectionIn(backTranslate(protein('sacB').slice(0, 100), 'first'))).toEqual([])
  })

  it('leaves an ordinary part alone', () => {
    expect(counterSelectionIn(filler(1200, 3))).toEqual([])
    expect(counterSelectionIn('ACGT')).toEqual([])
  })

  it('does not translate a backbone-sized fragment', () => {
    expect(counterSelectionIn(backTranslate(protein('ccdB'), 'first') + filler(MAX_SLOT_BP, 4))).toEqual([])
  })
})
