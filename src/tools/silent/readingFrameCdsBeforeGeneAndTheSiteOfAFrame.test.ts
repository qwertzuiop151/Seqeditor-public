// Three readings of the reading frame (the extra finding on the default frame, and review findings cs1-11 = cs2-15 and cs1-14):
//  - a gene and its CDS of the SAME range tie in the order of the frames; the file order decided, and with the gene first the window opened in the gene's frame 0 and ignored the
//    CDS's codon_start, so every "silent" proposal of a partial CDS changed its protein;
//  - where a site lies is a range of the plus strand, first base to last in plus-strand order: across the origin `from > to`, where the two end positions in numerical order gave "3-88" and
//    a mark of 86 bases for a site of 6 at 88..3;
//  - the position the Codon window names for a site is the construct's, not the index in the stretch that was optimized.
import { describe, expect, it } from 'vitest'
import { codingFramesForSelection, sitePlusSpan, toConstructPosition, type CodingFrame, type FrameFeature } from '../../util/readingFrame'
import { constructPositionOf } from '../codon/codingWindow'

const gene = (over: Partial<FrameFeature> = {}): FrameFeature => ({ id: 'g', name: 'x', type: 'gene', start: 0, end: 301, strand: 1, forward: true, codonStart: 1, ...over })
const cds = (over: Partial<FrameFeature> = {}): FrameFeature => ({ id: 'c', name: 'x', type: 'CDS', start: 0, end: 301, strand: 1, forward: true, codonStart: 3, ...over })

describe('a gene and a CDS of equal range', () => {
  it('open on the CDS, whichever is listed first: its codon_start (frame +2) is the default frame', () => {
    for (const order of [[gene(), cds()], [cds(), gene()]]) {
      const frames = codingFramesForSelection(order, { start: 0, end: 301 }, 302)
      expect(frames.map((f) => f.featureType)).toEqual(['CDS', 'GENE'])
      expect(frames[0].frameOffset).toBe(2)
      expect(frames[1].frameOffset).toBe(0)
    }
  })

  it('a shorter annotation still comes first, and one that contains the start of the selection before one that does not (the order the rule had)', () => {
    const shortGene = gene({ id: 'g2', name: 'short', start: 10, end: 99 })
    expect(codingFramesForSelection([cds(), shortGene], { start: 20, end: 60 }, 302).map((f) => f.id)).toEqual(['g2', 'c'])
    const other = cds({ id: 'c2', name: 'other', start: 200, end: 301 })
    expect(codingFramesForSelection([other, cds()], { start: 20, end: 250 }, 302).map((f) => f.id)).toEqual(['c', 'c2'])
  })

  it('two annotations of one type, length and range stay in name order', () => {
    const a = cds({ id: 'a', name: 'alpha' })
    const b = cds({ id: 'b', name: 'beta' })
    expect(codingFramesForSelection([b, a], { start: 0, end: 301 }, 302).map((f) => f.id)).toEqual(['a', 'b'])
  })
})

describe('where a site lies on the plus strand (sitePlusSpan)', () => {
  const forward = (over: Partial<CodingFrame> = {}): CodingFrame => ({ id: 'f', featureName: 'x', featureType: 'CDS', start: 10, end: 51, forward: true, frameOffset: 0, length: 42, ...over })

  it('a forward site is from its first to its last base', () => {
    expect(sitePlusSpan(forward(), 90, 18, 23)).toEqual({ from: 28, to: 33 })
  })

  it('a reverse site is read backwards: the plus strand holds its last coding base first', () => {
    const f = forward({ forward: false })
    // coding index i lies at plus position 51 - i
    expect(toConstructPosition(f, 90, 18)).toBe(33)
    expect(sitePlusSpan(f, 90, 18, 23)).toEqual({ from: 28, to: 33 })
  })

  it('a site across the origin has from > to: 88..3 (1-based) of a 90 bp construct is six bases, not "3-88"', () => {
    const wrapped = forward({ start: 69, end: 20 })
    const span = sitePlusSpan(wrapped, 90, 18, 23)
    expect(span).toEqual({ from: 87, to: 2 })
    const bases = span.to >= span.from ? span.to - span.from + 1 : 90 - span.from + span.to + 1
    expect(bases).toBe(6)
    // the reverse gene across the origin: coding index i lies at plus position (20 - i) mod 90, so indices 18..23 are plus positions 2, 1, 0, 89, 88, 87: the same six bases
    expect(sitePlusSpan(forward({ start: 69, end: 20, forward: false }), 90, 18, 23)).toEqual({ from: 87, to: 2 })
  })
})

describe('the position the Codon window names (constructPositionOf)', () => {
  const N = 4000
  const sequence = 'A'.repeat(N)

  it('through a forward CDS that begins at 2,001: a site at index 150 of the optimized stretch lies at 2,151 (1-based), not "151"', () => {
    const frame: CodingFrame = { id: 'f', featureName: 'x', featureType: 'CDS', start: 2000, end: 2599, forward: true, frameOffset: 0, length: 600 }
    const payload = { selection: { start: 2000, end: 2599 }, seqLen: N, coding: { sequence, frame, from: 0 } }
    expect(constructPositionOf(payload, 150, 156) + 1).toBe(2151)
  })

  it('counts from the first optimized base: the stretch starts at the first whole codon of the selection (from)', () => {
    const frame: CodingFrame = { id: 'f', featureName: 'x', featureType: 'CDS', start: 2000, end: 2599, forward: true, frameOffset: 0, length: 600 }
    const payload = { selection: { start: 2100, end: 2599 }, seqLen: N, coding: { sequence, frame, from: 99 } }
    expect(constructPositionOf(payload, 51, 57)).toBe(2000 + 99 + 51)
  })

  it('through a minus-strand CDS: the site is named by its first base on the plus strand, the lowest position (the gene is read from its end)', () => {
    const frame: CodingFrame = { id: 'f', featureName: 'x', featureType: 'CDS', start: 2000, end: 2599, forward: false, frameOffset: 0, length: 600 }
    const payload = { selection: { start: 2000, end: 2599 }, seqLen: N, coding: { sequence, frame, from: 0 } }
    // coding index i lies at plus position 2599 - i; the site covers indices 150..155, the plus strand holds 2444..2449
    expect(constructPositionOf(payload, 150, 156)).toBe(2444)
  })

  it('without a CDS the selection is the stretch: from its start, round the origin when it spans it', () => {
    expect(constructPositionOf({ selection: { start: 2000, end: 2599 }, seqLen: N }, 150, 156)).toBe(2150)
    expect(constructPositionOf({ selection: { start: 3990, end: 100 }, seqLen: N }, 20, 26)).toBe(10)
    expect(constructPositionOf({ selection: null, seqLen: N }, 150, 156)).toBe(150)
  })
})
