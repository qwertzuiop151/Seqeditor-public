// The reading frame is the load-bearing assumption of the whole module (#81): if it is wrong, every
// proposal is confidently wrong AND still passes the "protein unchanged" self-check, because that
// check runs in the same wrong frame. So the mapping in and out of the coding strand is pinned here,
// especially the ROUND TRIP for a reverse gene, where a sign error would be invisible.
import { describe, expect, it } from 'vitest'
import {
  codingFramesForSelection,
  describeFrame,
  frameSequence,
  frameVariants,
  isCodingFeature,
  rangesOverlap,
  selectionWindowInFrame,
  toConstructBase,
  toConstructPosition,
  type FrameFeature,
} from '../../util/readingFrame'
import { revComp } from '../../util/dna'
import { translate } from '../codon/geneticCode'

const feat = (o: Partial<FrameFeature>): FrameFeature => ({
  id: 'f1',
  name: 'bla',
  type: 'CDS',
  start: 0,
  end: 8,
  ...o,
})

describe('which annotations can define a frame', () => {
  it('accepts CDS and gene, rejects everything else', () => {
    expect(isCodingFeature({ type: 'CDS' })).toBe(true)
    expect(isCodingFeature({ type: 'cds' })).toBe(true)
    expect(isCodingFeature({ type: 'gene' })).toBe(true)
    expect(isCodingFeature({ type: 'promoter' })).toBe(false)
    expect(isCodingFeature({ type: 'misc_feature' })).toBe(false)
    expect(isCodingFeature({})).toBe(false)
  })
})

describe('rangesOverlap', () => {
  it('handles plain ranges', () => {
    expect(rangesOverlap({ start: 0, end: 10 }, { start: 5, end: 15 }, 100)).toBe(true)
    expect(rangesOverlap({ start: 0, end: 10 }, { start: 11, end: 15 }, 100)).toBe(false)
  })
  it('handles a range across the origin', () => {
    // 90..9 on a 100 bp circle.
    expect(rangesOverlap({ start: 90, end: 9 }, { start: 95, end: 96 }, 100)).toBe(true)
    expect(rangesOverlap({ start: 90, end: 9 }, { start: 5, end: 6 }, 100)).toBe(true)
    expect(rangesOverlap({ start: 90, end: 9 }, { start: 40, end: 50 }, 100)).toBe(false)
  })
})

describe('picking the frame', () => {
  it('offers only coding features that overlap the selection', () => {
    const features = [
      feat({ id: 'a', name: 'bla', start: 0, end: 59 }),
      feat({ id: 'b', name: 'promoter', type: 'promoter', start: 0, end: 59 }),
      feat({ id: 'c', name: 'far', start: 500, end: 560 }),
    ]
    const frames = codingFramesForSelection(features, { start: 10, end: 20 }, 1000)
    expect(frames.map((f) => f.id)).toEqual(['a'])
  })

  it('puts the feature CONTAINING the selection start first, then the shorter one', () => {
    const features = [
      feat({ id: 'big', name: 'operon', type: 'gene', start: 0, end: 899 }),
      feat({ id: 'small', name: 'gfp', start: 100, end: 399 }),
    ]
    const frames = codingFramesForSelection(features, { start: 150, end: 200 }, 1000)
    expect(frames.map((f) => f.id)).toEqual(['small', 'big'])
  })

  it('honours codon_start — a partial CDS does not begin on its own edge', () => {
    const [f] = codingFramesForSelection([feat({ codonStart: 2 })], { start: 0, end: 8 }, 100)
    expect(f.frameOffset).toBe(1)
  })

  it('offers the two alternative frames of the same feature', () => {
    const [f] = codingFramesForSelection([feat({ start: 0, end: 59 })], { start: 0, end: 10 }, 1000)
    expect(frameVariants(f).map((v) => v.frameOffset)).toEqual([0, 1, 2])
  })
})

describe('the coding strand', () => {
  const seq = 'ATGGAATTCAAA' + 'TTTTTTTTTTTT'

  it('a forward gene reads the plus strand as-is', () => {
    const [f] = codingFramesForSelection([feat({ start: 0, end: 11 })], { start: 0, end: 5 }, seq.length)
    expect(frameSequence(seq, f)).toBe('ATGGAATTCAAA')
    expect(translate(frameSequence(seq, f))).toBe('MEFK')
  })

  it('a REVERSE gene reads the reverse complement — not a frame shift, a different sequence', () => {
    const [f] = codingFramesForSelection(
      [feat({ start: 0, end: 11, strand: -1 })],
      { start: 0, end: 5 },
      seq.length,
    )
    expect(frameSequence(seq, f)).toBe(revComp('ATGGAATTCAAA').toUpperCase())
  })

  it('frameOffset skips bases at the CODING start, not at the plus-strand start', () => {
    const [f] = codingFramesForSelection(
      [feat({ start: 0, end: 11, strand: -1, codonStart: 2 })],
      { start: 0, end: 5 },
      seq.length,
    )
    expect(frameSequence(seq, f)).toBe(revComp('ATGGAATTCAAA').toUpperCase().slice(1))
  })
})

describe('mapping an edit back to the construct — the inverse that must not have a sign error', () => {
  const seq = 'ATGGAATTCAAAGGGCCCTTT'

  it('round-trips every position of a FORWARD gene', () => {
    const [f] = codingFramesForSelection([feat({ start: 3, end: 14 })], { start: 3, end: 5 }, seq.length)
    const coding = frameSequence(seq, f)
    for (let i = 0; i < coding.length; i++) {
      const pos = toConstructPosition(f, seq.length, i)
      expect(toConstructBase(f, coding[i])).toBe(seq[pos])
    }
  })

  it('round-trips every position of a REVERSE gene — mirrored AND complemented', () => {
    const [f] = codingFramesForSelection(
      [feat({ start: 3, end: 14, strand: -1 })],
      { start: 3, end: 5 },
      seq.length,
    )
    const coding = frameSequence(seq, f)
    for (let i = 0; i < coding.length; i++) {
      const pos = toConstructPosition(f, seq.length, i)
      // The base the tool computed lives on the coding strand; on the plus strand it is its
      // complement, and it must equal what is actually written there.
      expect(toConstructBase(f, coding[i])).toBe(seq[pos])
    }
  })

  it('round-trips across the ORIGIN of a circular construct', () => {
    const circ = 'GGGCCCTTTAAA' // 12 bp
    const [f] = codingFramesForSelection([feat({ start: 9, end: 5 })], { start: 10, end: 1 }, circ.length)
    const coding = frameSequence(circ, f)
    expect(coding.length).toBe(9) // 9,10,11,0,1,2,3,4,5
    for (let i = 0; i < coding.length; i++) {
      expect(toConstructBase(f, coding[i])).toBe(circ[toConstructPosition(f, circ.length, i)])
    }
  })

  it('round-trips a REVERSE gene across the origin', () => {
    const circ = 'GGGCCCTTTAAA'
    const [f] = codingFramesForSelection(
      [feat({ start: 9, end: 5, strand: -1 })],
      { start: 10, end: 1 },
      circ.length,
    )
    const coding = frameSequence(circ, f)
    for (let i = 0; i < coding.length; i++) {
      expect(toConstructBase(f, coding[i])).toBe(circ[toConstructPosition(f, circ.length, i)])
    }
  })
})

describe('the selection is the SEARCH scope, never the frame', () => {

  it('a selection inside a long gene maps to that stretch of the coding sequence', () => {
    const [f] = codingFramesForSelection([feat({ start: 0, end: 299 })], { start: 100, end: 199 }, 300)
    expect(selectionWindowInFrame(f, { start: 100, end: 199 }, 300)).toEqual({ from: 100, to: 199 })
  })

  it('for a REVERSE gene the same selection is at the mirrored end of the coding sequence', () => {
    const [f] = codingFramesForSelection(
      [feat({ start: 0, end: 299, strand: -1 })],
      { start: 100, end: 199 },
      300,
    )
    // Plus-strand 100..199 is coding 100..199 counted from the other end: 299-199 .. 299-100 (the middle of a gene is its own mirror image: this case shows nothing of the mirroring, the next do)
    expect(selectionWindowInFrame(f, { start: 100, end: 199 }, 300)).toEqual({ from: 100, to: 199 })
  })

  it('the first bases of the plus strand are the LAST of a reverse gene, and the last ones its first (review finding cst-18: the case above is symmetric)', () => {
    const [f] = codingFramesForSelection([feat({ start: 0, end: 299, strand: -1 })], { start: 0, end: 99 }, 300)
    expect(selectionWindowInFrame(f, { start: 0, end: 99 }, 300)).toEqual({ from: 200, to: 299 }) // 299-99 .. 299-0
    expect(selectionWindowInFrame(f, { start: 250, end: 299 }, 300)).toEqual({ from: 0, to: 49 }) // 299-299 .. 299-250
    expect(selectionWindowInFrame(f, { start: 120, end: 139 }, 300)).toEqual({ from: 160, to: 179 }) // 299-139 .. 299-120
    // and a forward gene reads them in the order they stand
    const [g] = codingFramesForSelection([feat({ start: 0, end: 299 })], { start: 0, end: 99 }, 300)
    expect(selectionWindowInFrame(g, { start: 0, end: 99 }, 300)).toEqual({ from: 0, to: 99 })
    expect(selectionWindowInFrame(g, { start: 120, end: 139 }, 300)).toEqual({ from: 120, to: 139 })
  })

  it('a reverse gene that begins inside the construct: the window counts from the gene\'s end, not from the construct\'s', () => {
    // the gene is plus-strand 50..149 on a reverse strand; plus 60..79 is coding 149-79 .. 149-60 = 70..89 of its 100 bases
    const [f] = codingFramesForSelection([feat({ start: 50, end: 149, strand: -1 })], { start: 60, end: 79 }, 300)
    expect(selectionWindowInFrame(f, { start: 60, end: 79 }, 300)).toEqual({ from: 70, to: 89 })
  })

  it('clips a selection that runs past the gene', () => {
    const [f] = codingFramesForSelection([feat({ start: 50, end: 149 })], { start: 0, end: 99 }, 300)
    expect(selectionWindowInFrame(f, { start: 0, end: 99 }, 300)).toEqual({ from: 0, to: 49 })
  })

  it('returns null when they do not really share bases', () => {
    const [f] = codingFramesForSelection([feat({ start: 50, end: 149 })], { start: 40, end: 60 }, 300)
    expect(selectionWindowInFrame(f, { start: 0, end: 10 }, 300)).toBeNull()
  })
})

describe('describeFrame', () => {
  it('names the feature, the range, the strand and the frame — so a wrong one is visible', () => {
    const [f] = codingFramesForSelection(
      [feat({ start: 100, end: 399, strand: -1, codonStart: 2 })],
      { start: 100, end: 110 },
      1000,
    )
    const text = describeFrame(f)
    expect(text).toContain('bla')
    expect(text).toContain('reverse strand')
    expect(text).toContain('+1')
    expect(text).toContain('101-400')
    // the whole line, in the order of the header: type and name, the range from 1, the strand and the frame, the length
    expect(text).toBe('CDS bla · 101-400 · reverse strand, frame +1 · 300 bp')
  })

  it('says where a frame crosses the origin: its two ends in the order the plus strand reads them, and "across the origin" (review finding cst-12)', () => {
    // 9..5 on a circle of 12: the bases 9, 10, 11, 0, 1, 2, 3, 4, 5, nine of them, counted from 1 as 10-6
    const [f] = codingFramesForSelection([feat({ start: 9, end: 5 })], { start: 10, end: 1 }, 12)
    expect(describeFrame(f)).toBe('CDS bla · 10-6 (across the origin) · forward strand · 9 bp')
    const [r] = codingFramesForSelection([feat({ start: 9, end: 5, strand: -1 })], { start: 10, end: 1 }, 12)
    expect(describeFrame(r)).toBe('CDS bla · 10-6 (across the origin) · reverse strand · 9 bp')
  })

  it('says nothing of the origin where a frame does not cross it, and writes thousands as the rest of the app does', () => {
    const [f] = codingFramesForSelection([feat({ start: 2000, end: 3496 })], { start: 2000, end: 2010 }, 5000)
    expect(describeFrame(f)).toBe('CDS bla · 2,001-3,497 · forward strand · 1,497 bp')
  })
})
