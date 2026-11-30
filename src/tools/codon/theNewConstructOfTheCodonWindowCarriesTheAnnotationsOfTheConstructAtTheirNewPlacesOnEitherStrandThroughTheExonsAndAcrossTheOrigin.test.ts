// "Open as new construct" of the Codon window (30.11.2026, his question on the window: why is the annotation gone?): the new construct is the optimized coding sequence WITH the annotations of the construct it was read
// from. The expectation does not use the code under test: an annotation that is whole in the new construct must hold, read in the direction of its strand, the same bases as the original did in the source (`extract`,
// written out below the way any GenBank reader does it), whatever the strand of the CDS, whether it is joined, whether the selection crosses the origin. Partial ones are marked, primers are whole or gone.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { codingReadOfSelection } from './codingWindow'
import { optimizedConstructOf } from './optimizedConstruct'
import { randomDna } from '../cloning/cloningTestSequences'

interface Feat { id: string; name: string; type: string; start: number; end: number; strand: 1 | -1; forward: boolean; locations?: { start: number; end: number }[]; notes?: Record<string, string[]>; kind?: 'primer' }

const plusBases = (seq: string, f: { start: number; end: number; locations?: { start: number; end: number }[] }): string =>
  (f.locations?.length ? f.locations : [{ start: f.start, end: f.end }]).map((s) => (s.start <= s.end ? seq.slice(s.start, s.end + 1) : seq.slice(s.start) + seq.slice(0, s.end + 1))).join('')
/** The bases of an annotation, read in the direction of its strand: the sequence a GenBank reader gives for its location. */
const extract = (seq: string, f: { start: number; end: number; strand: 1 | -1; locations?: { start: number; end: number }[] }): string => (f.strand === -1 ? revComp(plusBases(seq, f)) : plusBases(seq, f))

const ID = (feats: Feat[]) => Object.fromEntries(feats.map((f) => [f.id, f]))
const build = (seq: string, selection: { start: number; end: number }, features: Feat[], primers: Feat[] = []) => {
  const read = codingReadOfSelection(seq, selection, ID(features))
  if (!read || !read.inputSequence) throw new Error('no reading frame')
  const construct = (optimized: string) => optimizedConstructOf({ name: 'x_optimized', optimizedDna: optimized, inputSequence: read.inputSequence, selection, seqLen: seq.length, coding: read.coding, annotations: { features: ID(features), primers: ID(primers) } })
  return { read, construct }
}
const cds = (over: Partial<Feat>): Feat => ({ id: 'cds', name: 'gene1', type: 'CDS', start: 100, end: 399, strand: 1, forward: true, notes: { codon_start: ['1'], translation: ['MKV'] }, ...over })
const misc = (id: string, start: number, end: number, strand: 1 | -1 = 1): Feat => ({ id, name: id, type: 'misc_feature', start, end, strand, forward: strand === 1 })

describe('a CDS on the plus strand', () => {
  const seq = randomDna(600, 11)
  const features = [cds({}), misc('inside', 120, 135), misc('inside-minus', 200, 230, -1), misc('outside', 10, 50), misc('crossing', 90, 110)]
  const primers: Feat[] = [
    { ...misc('p-whole', 150, 170), type: 'primer_bind', kind: 'primer' },
    { ...misc('p-changed', 250, 270), type: 'primer_bind', kind: 'primer' },
    { ...misc('p-cut', 380, 420), type: 'primer_bind', kind: 'primer' },
  ]
  const { read, construct } = build(seq, { start: 100, end: 399 }, features, primers)

  it('keeps the bases of every whole annotation, in the direction of its strand, at its new place', () => {
    const optimized = read.inputSequence
    const out = construct(optimized)
    expect(out.sequence).toBe(optimized)
    for (const name of ['gene1', 'inside', 'inside-minus', 'p-whole']) {
      const carried = out.features.find((f) => f.name === name)
      const source = [...features, ...primers].find((f) => f.name === name)!
      expect(carried, name).toBeTruthy()
      expect(extract(out.sequence, carried!), name).toBe(extract(seq, source))
    }
    expect(out.features.find((f) => f.name === 'inside')).toMatchObject({ start: 20, end: 35, strand: 1 })
    expect(out.features.find((f) => f.name === 'inside-minus')).toMatchObject({ start: 100, end: 130, strand: -1 })
  })

  it('leaves out what lies outside the bases, marks a piece of an annotation, and says which primer annotations were not carried', () => {
    const out = construct(read.inputSequence)
    expect(out.features.some((f) => f.name === 'outside')).toBe(false)
    const crossing = out.features.find((f) => f.name.includes('crossing'))!
    expect(crossing.name).toBe('<crossing')
    expect(crossing).toMatchObject({ start: 0, end: 10 })
    expect(crossing.notes.note?.[0]).toMatch(/^Partial annotation: 11 of 21 bp are in this product; the original continues past its left end\.$/)
    expect(out.droppedPrimers).toEqual(['p-cut'])
  })

  it('drops a primer annotation over a base the optimization changed, and keeps the one that stayed', () => {
    const changed = read.inputSequence.split('')
    changed[250 - 100] = changed[250 - 100] === 'A' ? 'G' : 'A'
    const out = construct(changed.join(''))
    expect(out.features.some((f) => f.name === 'p-whole')).toBe(true)
    expect(out.features.some((f) => f.name === 'p-changed')).toBe(false)
    expect(out.droppedPrimers.sort()).toEqual(['p-changed', 'p-cut'])
  })

  it('writes the CDS it was read through with codon_start 1 and the qualifiers of the original', () => {
    const out = construct(read.inputSequence)
    const gene = out.features.find((f) => f.name === 'gene1')!
    expect(gene).toMatchObject({ type: 'CDS', start: 0, end: 299, strand: 1 })
    expect(gene.notes.codon_start).toEqual(['1'])
    expect(gene.notes.translation).toEqual(['MKV'])
  })
})

describe('a CDS on the minus strand', () => {
  const seq = randomDna(600, 12)
  const features = [cds({ strand: -1, forward: false }), misc('inside', 120, 135), misc('inside-minus', 200, 230, -1)]
  const { read, construct } = build(seq, { start: 100, end: 399 }, features)
  it('is the reverse complement of the stretch: positions mirrored, strands turned, the bases of every annotation the same', () => {
    const out = construct(read.inputSequence)
    expect(out.sequence).toBe(revComp(seq.slice(100, 400)))
    expect(out.features.find((f) => f.name === 'gene1')).toMatchObject({ start: 0, end: 299, strand: 1 })
    // the base at construct position p is the base 399 - p of the new sequence (the stretch is 100..399, read backwards)
    expect(out.features.find((f) => f.name === 'inside')).toMatchObject({ start: 399 - 135, end: 399 - 120, strand: -1 })
    for (const f of features) expect(extract(out.sequence, out.features.find((x) => x.name === f.name)!), f.name).toBe(extract(seq, f))
  })
})

describe('a joined CDS (exons with an intron between them)', () => {
  const seq = randomDna(700, 13)
  const exons = [{ start: 100, end: 249 }, { start: 301, end: 450 }] // 150 + 150 bases, an intron of 51
  for (const [label, strand] of [['plus', 1], ['minus', -1]] as const) {
    it(`on the ${label} strand: an annotation in an exon is where the exons were joined, one across the intron says so`, () => {
      const features = [cds({ start: 100, end: 450, locations: exons, strand, forward: strand === 1 }), misc('in-exon-2', 320, 340), misc('across', 240, 310), misc('in-intron', 260, 280)]
      const { read, construct } = build(seq, { start: 100, end: 450 }, features)
      const out = construct(read.inputSequence)
      expect(out.sequence.length).toBe(300)
      const gene = out.features.find((f) => f.name === 'gene1')!
      expect(gene).toMatchObject({ start: 0, end: 299, strand: 1 })
      expect(gene.locations).toBeUndefined()
      const inExon = out.features.find((f) => f.name === 'in-exon-2')!
      expect(extract(out.sequence, inExon)).toBe(extract(seq, features[1]))
      expect(out.features.some((f) => f.name === 'in-intron')).toBe(false)
      const across = out.features.find((f) => f.name.includes('across'))!
      expect(across.notes.note?.join(' ')).toMatch(/Partial annotation: \d+ of 71 bp are in this product/)
    })
  }
})

describe('only a stretch of the CDS selected', () => {
  const seq = randomDna(600, 14)
  const features = [cds({}), misc('inside', 150, 160)]
  const { read, construct } = build(seq, { start: 130, end: 330 }, features)
  it('carries the CDS as a piece, marked at both ends, with the whole codons the selection covers', () => {
    const out = construct(read.inputSequence)
    expect(out.sequence.length % 3).toBe(0)
    const gene = out.features.find((f) => f.name.includes('gene1'))!
    expect(gene.name).toBe('<gene1>')
    expect(gene.notes.note?.[0]).toMatch(/^Partial annotation: \d+ of 300 bp are in this product; the original continues past both its ends\.$/)
    expect(out.features.find((f) => f.name === 'inside')).toBeTruthy()
  })
})

describe('across the origin of a circular construct', () => {
  const seq = randomDna(600, 15)
  // a CDS of 120 bases that begins 60 bases before the end and runs on past the origin: 540..599 then 0..59
  const features = [cds({ start: 540, end: 59 }), misc('after-origin', 10, 20), misc('before-origin', 560, 570)]
  const { read, construct } = build(seq, { start: 540, end: 59 }, features)
  it('places the annotations on either side of the origin one after the other', () => {
    const out = construct(read.inputSequence)
    expect(out.sequence).toBe((seq.slice(540) + seq.slice(0, 60)).toUpperCase())
    expect(out.features.find((f) => f.name === 'before-origin')).toMatchObject({ start: 20, end: 30 })
    expect(out.features.find((f) => f.name === 'after-origin')).toMatchObject({ start: 70, end: 80 })
    for (const f of features) expect(extract(out.sequence, out.features.find((x) => x.name === f.name)!), f.name).toBe(extract(seq.toUpperCase(), f))
  })
})

describe('no annotation given', () => {
  it('is the optimized sequence alone', () => {
    const out = optimizedConstructOf({ name: 'n', optimizedDna: 'ATGAAA', inputSequence: 'ATGAAG', selection: null })
    expect(out).toEqual({ name: 'n', sequence: 'ATGAAA', circular: false, features: [], droppedPrimers: [] })
  })
})
