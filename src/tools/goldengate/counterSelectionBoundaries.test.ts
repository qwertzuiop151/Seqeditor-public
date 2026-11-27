// Golden Gate placeholder genes at their boundaries: how many of a gene's windows make a slot an empty vector (half of them, counted from either end of the protein), how short and how long
// a slot may be, which reading frames are looked at, how short a CDS may be to be offered as a gene, and that a gene is in the list of a system once. Found by the mutation test of the core
// (dev/golden-gate/golden-gate-core-mutation-test.mjs): each of these boundaries could be moved by one without a failure of any test of the module or any check of the end-to-end gate.
// The expected verdicts follow from the arrangement written here (ccdB is 101 residues, so 82 windows of 20 and half of them are 41), never from the code under test.
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { synonymousCodons } from '../codon/geneticCode'
import { COUNTER_SELECTION_MARKERS, MAX_SLOT_BP, counterSelectionIn, markerFromFolder, normalizeMarker, proteinOfCds, withMarker } from './counterSelection'
import { filler } from './syntheticParts'

const back = (protein: string): string => [...protein].map((aa) => synonymousCodons(aa)[0]).join('')
const ccdB = COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!
// twenty different residues: one window, so a slot of exactly 60 bases can hold it
const ONE_WINDOW = { name: 'one', protein: 'ACDEFGHIKLMNPQRSTVWY' }

describe('how much of a gene a slot has to hold', () => {
  it('is the arrangement that was written (control): 101 residues, 82 windows of 20, so 41 are half', () => {
    expect(ccdB.protein).toHaveLength(101)
  })

  it('is half of its windows, counted from the start of the protein: residues 0 to 59 hold 41 of them, 0 to 58 hold 40', () => {
    expect(counterSelectionIn(back(ccdB.protein.slice(0, 60)), [ccdB])).toEqual(['ccdB'])
    expect(counterSelectionIn(back(ccdB.protein.slice(0, 59)), [ccdB])).toEqual([])
  })

  it('is half of its windows, counted from the end of the protein as well: residues 41 to 100 hold 41 of them (the last window among them), 42 to 100 hold 40', () => {
    expect(counterSelectionIn(back(ccdB.protein.slice(41)), [ccdB])).toEqual(['ccdB'])
    expect(counterSelectionIn(back(ccdB.protein.slice(42)), [ccdB])).toEqual([])
  })
})

describe('how long a slot may be', () => {
  const gene = back(ONE_WINDOW.protein) // 60 bases

  it('is at least one window of the gene, 60 bases, and no more than MAX_SLOT_BP', () => {
    expect(counterSelectionIn(gene, [ONE_WINDOW])).toEqual(['one'])
    expect(counterSelectionIn(gene.slice(0, 59), [ONE_WINDOW])).toEqual([])
    expect(counterSelectionIn(gene + filler(MAX_SLOT_BP - 60, 5), [ONE_WINDOW])).toEqual(['one'])
    expect(counterSelectionIn(gene + filler(MAX_SLOT_BP - 59, 5), [ONE_WINDOW])).toEqual([])
  })
})

describe('the reading frames of a slot', () => {
  it('are all six: the gene is found with 0, 1 or 2 bases before it, on either strand', () => {
    const found = [0, 1, 2].flatMap((offset) => [false, true].map((onBottom) => {
      const dna = 'AC'.repeat(2).slice(0, offset) + back(ccdB.protein)
      return counterSelectionIn(onBottom ? revComp(dna) : dna, [ccdB]).join()
    }))
    expect(found).toEqual(['ccdB', 'ccdB', 'ccdB', 'ccdB', 'ccdB', 'ccdB'])
  })
})

describe('a gene added to the list of a system', () => {
  const [a, b, c] = [{ name: 'ccdB', protein: ccdB.protein }, { name: 'sacB', protein: 'M'.repeat(30) }, { name: 'lacZ alpha', protein: 'A'.repeat(30) }]

  it('is in the list once, whatever the case of its name: the first gene of an empty list, the third of two, and not a second copy of one that is there', () => {
    expect(withMarker([], a)).toEqual([a])
    expect(withMarker([a, b], c)).toEqual([a, b, c])
    expect(withMarker([a, b], { ...b, name: 'SACB' })).toEqual([a, b])
    expect(withMarker([a, b], { ...a, name: 'CCDb' })).toEqual([a, b])
  })
})

describe('a marker as the store may hold it', () => {
  it('has at least one window of 20 residues, letters only', () => {
    expect(normalizeMarker({ name: 'x', protein: ONE_WINDOW.protein })).toEqual({ name: 'x', protein: ONE_WINDOW.protein })
    expect(normalizeMarker({ name: 'x', protein: ONE_WINDOW.protein.slice(1) })).toBeNull()
  })
})

describe('a CDS that is offered as a gene', () => {
  const protein = ONE_WINDOW.protein
  const recordWith = (cds: string): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: 'p.gb', displayName: 'p.gb', comments: [], circular: true, length: 200 + cds.length, sequence: filler(100, 7) + cds + filler(100, 8), features: [], name: 'p' })
  const feature = (len: number) => ({ name: 'x', type: 'CDS', start: 100, end: 100 + len - 1, strand: 1 as const, qualifiers: {} })

  it('is at least 20 residues (60 bases): one residue less is none', () => {
    const rec = recordWith(back(protein))
    expect(proteinOfCds(rec, feature(60))).toBe(protein)
    expect(proteinOfCds(rec, feature(57))).toBe('')
  })

  it('may have a stop codon after its 20 residues, which is not counted', () => {
    const rec = recordWith(back(protein) + 'TAA')
    expect(proteinOfCds(rec, feature(63))).toBe(protein)
  })

  it('is at most 2000 residues: one more is a whole operon or a mis-annotation', () => {
    const rec = recordWith(back('M' + 'A'.repeat(1999)) + 'GCT')
    expect(proteinOfCds(rec, feature(6000))).toHaveLength(2000)
    expect(proteinOfCds(rec, feature(6003))).toBe('')
  })

  it('is read from the folders as a gene by its name (control)', () => {
    const rec = { ...recordWith(back(protein)), features: [{ name: 'gene', type: 'CDS', start: 100, end: 159, strand: 1 as const, qualifiers: {} }] }
    expect(markerFromFolder([rec], 'gene')).toEqual({ name: 'gene', protein })
  })
})
