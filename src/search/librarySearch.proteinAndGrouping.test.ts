// Protein search across the origin, typed characters that are regex operators, and the cost of grouping hits.
//
// Whole-app review 22.11.2026 (search-reads-designer-13, -14, -16):
//   * the six frames were translated to the END of the string, so on a circular molecule (every .gb and .fasta
//     opens circular) a motif whose codons span position 1 was in no frame;
//   * the protein motif went into a RegExp unescaped: `MK(` threw during render and took the Search library
//     window down, `M?` matched the empty string at every residue;
//   * grouping the hits upper-cased the WHOLE record sequence once per hit.
// The real functions run here: searchRecord, searchLibrary, flattenHits, groupHits, matchedBases.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flattenHits, groupHits, matchedBases, searchLibrary, searchRecord, type SearchRecord } from './librarySearch'

const record = (sequence: string, over: Partial<SearchRecord> = {}): SearchRecord => ({
  folderIdx: 0,
  folderName: 'Plasmids',
  rel: 'x.gb',
  displayName: 'x.gb',
  comments: [],
  circular: true,
  length: sequence.length,
  sequence,
  features: [],
  ...over,
})

// 120 bases, no histidine codon anywhere in any frame (only A and G), so a His tag can only be the one put in.
const FILLER = 'AAGGAAAGAGGA'.repeat(10)

describe('protein search on a circular molecule crosses the origin', () => {
  // His6 = 18 bases; 12 of them (4 codons) at the END of the sequence, 6 (2 codons) at the START
  const split = record('CATCAT' + FILLER + 'CATCATCATCAT')

  it('finds a motif whose codons span position 1, with the position wrapped as in sequence mode', () => {
    const protein = searchRecord(split, { mode: 'protein', text: 'HHHHHH' })
    const dna = searchRecord(split, { mode: 'sequence', text: 'CATCATCATCATCATCAT' })
    expect(dna?.hits.map((h) => [h.start, h.end])).toEqual([[127, 6]])
    expect(protein?.hits.filter((h) => h.forward).map((h) => [h.start, h.end, h.label])).toEqual([[127, 6, 'HHHHHH']])
  })

  it('finds it on the reverse strand too', () => {
    // the reverse complement of the record above carries the same tag on its minus strand, across the origin
    const rc = [...split.sequence].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c]).join('')
    const hits = searchRecord(record(rc), { mode: 'protein', text: 'HHHHHH' })?.hits.filter((h) => !h.forward) ?? []
    expect(hits).toHaveLength(1)
    expect(hits[0].start).toBeGreaterThan(hits[0].end) // spans the origin
    expect(matchedBases(hits[0], rc)).toBe('CATCATCATCATCATCAT')
  })

  it('reports a motif inside the molecule once, not once per lap', () => {
    const inner = record(FILLER.slice(0, 60) + 'CATCATCATCATCATCAT' + FILLER.slice(60))
    expect(searchRecord(inner, { mode: 'protein', text: 'HHHHHH' })?.hits.filter((h) => h.forward).map((h) => [h.start, h.end])).toEqual([[61, 78]])
  })

  it('control: the same split tag on a LINEAR molecule is not a hit', () => {
    expect(searchRecord(record(split.sequence, { circular: false }), { mode: 'protein', text: 'HHHHHH' })).toBeNull()
  })
})

describe('a protein motif is searched as typed: no character is a regex operator', () => {
  const tagged = record(FILLER.slice(0, 60) + 'ATGAAACATCATTAA' + FILLER.slice(60), { circular: false }) // M K H H *

  it.each(['MK(', 'A[', 'SK(+)', 'HH)', '?MK', 'MK\\'])('%s does not throw', (text) => {
    expect(() => searchLibrary([tagged], { mode: 'protein', text })).not.toThrow()
    expect(searchLibrary([tagged], { mode: 'protein', text })).toHaveLength(0)
  })

  it.each(['M?', 'MK|', 'HH.', 'K+'])('%s matches nothing, because no protein holds that character', (text) => {
    expect(searchLibrary([tagged], { mode: 'protein', text })).toHaveLength(0)
  })

  it('control: residues, the X wildcard and the stop still match', () => {
    const labels = (text: string) => searchLibrary([tagged], { mode: 'protein', text }).flatMap((f) => f.hits.filter((h) => h.forward).map((h) => h.label))
    expect(labels('MK')).toEqual(['MK'])
    expect(labels('MXHH')).toEqual(['MKHH'])
    expect(labels('HH*')).toEqual(['HH*'])
  })
})

describe('grouping hits costs what the hits cover, not the molecule', () => {
  afterEach(() => vi.restoreAllMocks())

  it('upper-cases only the bases of each hit', () => {
    // 60 kb, lower case as the GenBank reader returns it, with a 4-base query that hits hundreds of times
    let seed = 7
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff)
    const genome = record(Array.from({ length: 60_000 }, () => 'acgt'[(next() >> 16) % 4]).join(''))
    const flat = flattenHits(searchLibrary([genome], { mode: 'sequence', text: 'GCAT' }))
    expect(flat.length).toBeGreaterThan(200)

    let upperCased = 0
    const original = String.prototype.toUpperCase
    vi.spyOn(String.prototype, 'toUpperCase').mockImplementation(function (this: string) {
      upperCased += this.length
      return original.call(this)
    })
    const groups = groupHits(flat)
    vi.restoreAllMocks()

    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(flat.length)
    // every hit covers 4 bases, and a minus-strand hit has them upper-cased once more by revComp;
    // before the fix this was hits x 60 000 (36.8 million characters here)
    expect(upperCased).toBeLessThanOrEqual(flat.length * 4 * 2)
  })

  it('control: the bases of a hit are still read upper-case, on its strand, across the origin', () => {
    expect(matchedBases({ start: 2, end: 5, forward: true }, 'acgtacgt')).toBe('CGTA')
    expect(matchedBases({ start: 2, end: 5, forward: false }, 'acgtacgt')).toBe('TACG')
    expect(matchedBases({ start: 7, end: 2, forward: true }, 'acgtacgg')).toBe('GGAC')
    expect(matchedBases({ start: 1, end: 3, forward: true }, '')).toBe('')
  })
})
