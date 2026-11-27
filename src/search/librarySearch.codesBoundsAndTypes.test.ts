// Library search: ambiguity codes in the file's sequence, a length bound typed with a thousands separator, and a chosen feature type
// that is no longer in the index.
//
// Whole-app review packet 3:
//   * search-reads-designer-12: a query N became the class [ACGT], so the literal N of a file never matched it, and a verbatim
//     substring such as 'GTNNAC' was reported as no match.
//   * search-reads-designer-10: Number('5,000') is NaN, which no record fails, so the bound was ignored; Number('5.000') is 5.
//   * search-reads-designer-11: the type select fell back to showing 'all types' while the query kept filtering by the old type.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { effectiveFeatureType, lengthFieldProps, parseLengthBound, searchLibrary, searchRecord, type SearchRecord } from './librarySearch'

const rec = (over: Partial<SearchRecord> = {}): SearchRecord => ({
  folderIdx: 0,
  folderName: 'Plasmide',
  rel: 'x.gb',
  displayName: 'x.gb',
  comments: [],
  circular: false,
  length: 0,
  sequence: '',
  features: [],
  ...over,
})
const at = (r: SearchRecord, text: string) => searchRecord(r, { mode: 'sequence', text })?.hits.map((h) => `${h.start}-${h.end}${h.forward ? '+' : '-'}`) ?? []

describe('ambiguity codes in the subject', () => {
  const withN = rec({ sequence: 'TTTTACGTNNACGTTTTT', length: 18 })

  it('a query copied from the file, Ns included, is found', () => {
    expect(at(withN, 'GTNNAC')).toContain('7-12+')
    expect(at(withN, 'ACGTNNACGT')).toContain('5-14+')
  })

  it('a query code matches the codes it covers: R matches A, G and R; Y does not match R', () => {
    const r = rec({ sequence: 'CCCCARGCCCC', length: 11 })
    expect(at(r, 'CRRG')).toEqual(['4-7+'])
    expect(at(r, 'CRYG')).toEqual([])
  })

  it('controls: a concrete base does not match an N of the file; N still matches concrete bases', () => {
    expect(at(withN, 'GTAAAC')).toEqual([])
    expect(at(rec({ sequence: 'TTTTGTAGACTTTT', length: 14 }), 'GTNNAC')).toContain('5-10+')
  })
})

describe('a length bound as typed', () => {
  it('grouped digits are read as one number', () => {
    expect(parseLengthBound('5,000')).toBe(5000)
    expect(parseLengthBound('5.000')).toBe(5000)
    expect(parseLengthBound(' 12 500 ')).toBe(12500)
    expect(parseLengthBound('1,234,567')).toBe(1234567)
    expect(parseLengthBound('5000')).toBe(5000)
  })

  it('an empty field is no bound; anything else is not a number', () => {
    expect(parseLengthBound('')).toBeUndefined()
    expect(parseLengthBound('   ')).toBeUndefined()
    expect(parseLengthBound('5.5')).toBeNaN()
    expect(parseLengthBound('50,00')).toBeNaN()
    expect(parseLengthBound('abc')).toBeNaN()
  })

  it("'5,000' as a maximum keeps the 3,000 bp construct and drops the 10,000 bp one", () => {
    const small = rec({ rel: 'small.gb', length: 3000, sequence: 'ACGTACGTAC', features: [{ name: 'GFP', type: 'CDS', start: 0, end: 5, strand: 1, qualifiers: {} }] })
    const big = rec({ rel: 'big.gb', length: 10000, sequence: 'ACGTACGTAC', features: [{ name: 'GFP', type: 'CDS', start: 0, end: 5, strand: 1, qualifiers: {} }] })
    const files = searchLibrary([small, big], { mode: 'feature', text: 'GFP', maxLength: parseLengthBound('5,000') })
    expect(files.map((f) => f.record.rel)).toEqual(['small.gb'])
  })
})

describe('the feature type the query filters by', () => {
  it('is the chosen one while the index has it, and none when it is gone', () => {
    expect(effectiveFeatureType('terminator', ['CDS', 'terminator'])).toBe('terminator')
    expect(effectiveFeatureType('terminator', ['CDS'])).toBe('')
    expect(effectiveFeatureType('', ['CDS'])).toBe('')
  })
})

describe('a Length (bp) field that does not hold a number', () => {
  it('is marked, with the reason as its tooltip', () => {
    expect(lengthFieldProps('abc')).toEqual({ className: 'bp3-input bp3-small bp3-intent-danger', title: 'Not a number of base pairs.', 'aria-invalid': true })
    expect(lengthFieldProps('5k').className).toContain('bp3-intent-danger')
  })
  it('an empty field and a number, grouped or not, are not marked (controls)', () => {
    for (const t of ['', '  ', '5000', '5,000', '12 500']) expect(lengthFieldProps(t)).toEqual({ className: 'bp3-input bp3-small' })
  })
  it('the view uses it for both fields', () => {
    const src = readFileSync(new URL('./LibrarySearchView.tsx', import.meta.url), 'utf8')
    expect(src).toContain('{...lengthFieldProps(minLength)}')
    expect(src).toContain('{...lengthFieldProps(maxLength)}')
  })
})
