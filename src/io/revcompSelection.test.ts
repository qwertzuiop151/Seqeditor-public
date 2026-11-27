// BL-24 unit coverage — lossless "Reverse Complement Selection".
//
// The point of these tests is the DATA-LOSS guarantee: OVE's native action drops
// every annotation that only partially overlaps the flipped range. Here we assert
// (a) the bases are correctly reverse-complemented, (b) length is preserved, and
// (c) NO annotation is ever lost (output count >= input count) — for features
// fully inside / fully outside / crossing the left edge / crossing the right edge
// / containing the whole region, plus an origin-wrapping selection, a reverse-
// strand feature, and a primer.
//
// Reference sequence (16 bp, non-palindromic, distinct blocks):
//   index:  0123 4567 89AB CDEF
//   bases:  TTTT AAAA CCCC GGGG   -> 'TTTTAAAACCCCGGGG'
// Flip region [4..11] = 'AAAACCCC'; revcomp('AAAACCCC') = 'GGGGTTTT', so the
// result sequence is 'TTTT' + 'GGGGTTTT' + 'GGGG' = 'TTTTGGGGTTTTGGGG'.
//
// Run: `npx vitest run src/io/revcompSelection.test.ts`

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reverseComplementRange, type Annotation, type RcSequenceData } from './revcompSelection'

const SEQ = 'TTTTAAAACCCCGGGG'

const count = (d: RcSequenceData) =>
  (d.features?.length ?? 0) + (d.primers?.length ?? 0)

function base(
  features: Annotation[] = [],
  primers: Annotation[] = [],
  circular = false,
): RcSequenceData {
  return { sequence: SEQ, circular, features, primers }
}

describe('reverseComplementRange — BL-24 lossless flip', () => {
  it('reverse-complements the base range and preserves length', () => {
    const out = reverseComplementRange(base(), 4, 11)
    expect(out.sequence).toBe('TTTTGGGGTTTTGGGG')
    expect(out.sequence.length).toBe(SEQ.length)
  })

  it('feature fully OUTSIDE the region is untouched', () => {
    const f: Annotation = { name: 'up', type: 'misc', start: 0, end: 3, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    expect(out.features![0]).toMatchObject({ start: 0, end: 3, strand: 1, forward: true })
    expect(out.features![0].locations).toBeUndefined()
    expect(count(out)).toBe(1)
  })

  it('feature fully INSIDE is reflected and its strand flips', () => {
    const f: Annotation = { name: 'in', type: 'CDS', start: 5, end: 7, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    // 5->10, 7->8; run [8..10]; strand flipped.
    expect(out.features![0]).toMatchObject({ start: 8, end: 10, strand: -1, forward: false })
    expect(out.features![0].locations).toBeUndefined()
    expect(count(out)).toBe(1)
  })

  it('feature crossing the LEFT edge SPLITS; the flipped piece is the opposite strand (FB-4/4b)', () => {
    const f: Annotation = { name: 'crossL', type: 'gene', start: 2, end: 6, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    // outside 2,3 stay (fwd); inside 4,5,6 -> 11,10,9 flips to reverse => two SEPARATE features.
    const feats = [...out.features!].sort((a, b) => a.start - b.start)
    expect(feats).toHaveLength(2)
    expect(feats[0]).toMatchObject({ start: 2, end: 3, strand: 1, name: 'crossL' }) // outside: original strand
    expect(feats[1]).toMatchObject({ start: 9, end: 11, strand: -1, name: 'crossL' }) // inside: FLIPPED
    feats.forEach((g) => expect(g.locations).toBeUndefined())
  })

  it('feature crossing the RIGHT edge is SPLIT into two separate features (FB-4)', () => {
    const f: Annotation = { name: 'crossR', type: 'gene', start: 10, end: 14, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    // inside 10,11 -> 5,4; outside 12,13,14 stay => two runs [4..5] + [12..14], SEPARATE.
    const feats = out.features!
    expect(feats).toHaveLength(2)
    const spans = feats.map((g) => `${g.start}..${g.end}`).sort((a, b) => parseInt(a) - parseInt(b))
    expect(spans).toEqual(['4..5', '12..14'])
    feats.forEach((g) => expect(g.locations).toBeUndefined())
  })

  it('feature CONTAINING the flipped region splits: flanks keep strand, middle flips (FB-4b)', () => {
    const f: Annotation = { name: 'span', type: 'gene', start: 3, end: 12, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    // outside 3 (fwd) | inside 4..11 reflected onto itself (reverse) | outside 12 (fwd) => 3 pieces.
    const feats = [...out.features!].sort((a, b) => a.start - b.start)
    expect(feats).toHaveLength(3)
    expect(feats[0]).toMatchObject({ start: 3, end: 3, strand: 1 })
    expect(feats[1]).toMatchObject({ start: 4, end: 11, strand: -1 })
    expect(feats[2]).toMatchObject({ start: 12, end: 12, strand: 1 })
  })

  it('feature EXACTLY equal to the region flips strand, keeps coords', () => {
    const f: Annotation = { name: 'exact', type: 'CDS', start: 4, end: 11, strand: 1, forward: true }
    const out = reverseComplementRange(base([f]), 4, 11)
    expect(out.features![0]).toMatchObject({ start: 4, end: 11, strand: -1, forward: false })
    expect(count(out)).toBe(1)
  })

  it('a REVERSE-strand feature fully inside flips to forward', () => {
    const f: Annotation = { name: 'rev', type: 'primer_bind', start: 5, end: 7, strand: -1, forward: false }
    const out = reverseComplementRange(base([f]), 4, 11)
    expect(out.features![0]).toMatchObject({ start: 8, end: 10, strand: 1, forward: true })
    expect(count(out)).toBe(1)
  })

  it('a PRIMER is remapped too and never dropped', () => {
    const p: Annotation = { name: 'oJF1', type: 'primer', start: 6, end: 9, strand: 1, forward: true }
    const out = reverseComplementRange(base([], [p]), 4, 11)
    // 6->9, 9->6 => run [6..9]; fully inside => strand flips.
    expect(out.primers![0]).toMatchObject({ start: 6, end: 9, strand: -1, forward: false })
    expect(count(out)).toBe(1)
  })

  it('an ORIGIN-WRAPPING selection flips bases across the origin and loses nothing', () => {
    // circular; region [14..1] wraps: positions 14,15,0,1 = 'GGTT'; revcomp='AACC'.
    const f: Annotation = { name: 'wrapFeat', type: 'gene', start: 15, end: 0, strand: 1, forward: true }
    const out = reverseComplementRange(base([f], [], true), 14, 1)
    // pos14->'A',15->'A',0->'C',1->'C'; rest unchanged.
    expect(out.sequence).toBe('CCTTAAAACCCCGGAA')
    expect(out.sequence.length).toBe(SEQ.length)
    // feature [15..0] (inside the wrap region) reflects onto [15..0] again, strand flips.
    const g = out.features![0]
    expect(g.start).toBe(15)
    expect(g.end).toBe(0)
    expect(g.strand).toBe(-1)
    expect(count(out)).toBe(1)
  })

  it('splits crossing features but loses nothing (FB-4): every original name survives', () => {
    const features: Annotation[] = [
      { name: 'out', type: 'misc', start: 0, end: 3, strand: 1, forward: true },
      { name: 'in', type: 'CDS', start: 5, end: 7, strand: 1, forward: true },
      { name: 'crossL', type: 'gene', start: 2, end: 6, strand: 1, forward: true },
      { name: 'crossR', type: 'gene', start: 10, end: 14, strand: 1, forward: true },
    ]
    const primers: Annotation[] = [
      { name: 'p1', type: 'primer', start: 8, end: 9, strand: -1, forward: false },
    ]
    const out = reverseComplementRange(base(features, primers), 4, 11)
    // out=1 (no split), in=1 (no split), crossL splits into 2, crossR splits into 2 => 6.
    expect(out.features).toHaveLength(6)
    expect(out.primers).toHaveLength(1)
    // Nothing lost: non-crossing names once, crossing names twice (the two pieces).
    const names = out.features!.map((f) => f.name)
    expect(names).toContain('out')
    expect(names).toContain('in')
    expect(names.filter((n) => n === 'crossL')).toHaveLength(2)
    expect(names.filter((n) => n === 'crossR')).toHaveLength(2)
  })

  it('leaves bases outside the region byte-for-byte identical', () => {
    const out = reverseComplementRange(base(), 4, 11)
    expect(out.sequence.slice(0, 4)).toBe(SEQ.slice(0, 4)) // 'TTTT'
    expect(out.sequence.slice(12)).toBe(SEQ.slice(12)) // 'GGGG'
  })
})

// Whole-app review 22.11.2026: every annotation was rebuilt from its OUTER span and `locations` was
// deleted, also for features nowhere near the flipped range. One Reverse Complement Selection
// anywhere in a record turned every intron-containing CDS (`join(...)`) into one continuous block.
describe('reverseComplementRange and joined features (`locations`)', () => {
  // 5 kb; a CDS join(100..200,300..400) in 0-based inclusive coordinates.
  const LEN = 5000
  const cds = (): Annotation => ({ id: 'cds1', name: 'cds1', type: 'CDS', start: 99, end: 399, strand: 1, forward: true, locations: [{ start: 99, end: 199 }, { start: 299, end: 399 }] })
  const doc = (features: Annotation[], circular = true): RcSequenceData => ({ sequence: 'ACGTTGCAAC'.repeat(LEN / 10), circular, features, primers: [] })
  // The bases a feature covers, read from its locations (or its one span).
  const covered = (f: Annotation) => (f.locations ?? [{ start: f.start, end: f.end }]).flatMap((l) => Array.from({ length: l.end - l.start + 1 }, (_, i) => l.start + i))

  it('a joined feature far from the flipped range comes back exactly as it was', () => {
    for (const circular of [true, false]) {
      const out = reverseComplementRange(doc([cds()], circular), 999, 1099)
      expect(out.features).toEqual([cds()])
    }
  })

  it('a flip inside the intron does not touch the feature', () => {
    const out = reverseComplementRange(doc([cds()]), 219, 279)
    expect(out.features).toEqual([cds()])
  })

  it('a joined feature fully inside the range is mirrored span by span and stays one feature', () => {
    // Range 50..500 (0-based 49..499): position p maps to 49 + 499 - p.
    const out = reverseComplementRange(doc([cds()]), 49, 499)
    expect(out.features).toHaveLength(1)
    const f = out.features![0]
    expect(f.id).toBe('cds1')
    expect(f.strand).toBe(-1)
    expect(f.forward).toBe(false)
    expect(f.locations).toEqual([{ start: 149, end: 249 }, { start: 349, end: 449 }])
    expect([f.start, f.end]).toEqual([149, 449])
    // The intron stays an intron: 101 + 101 bases covered, not the 301 of the outer span.
    expect(covered(f)).toHaveLength(202)
  })

  it('a joined feature crossing the edge keeps its spans in both parts and covers the same number of bases', () => {
    // Range 150..350 (0-based 149..349) cuts both exons. Outside: 99..148 and 350..399 (forward).
    // Inside: 149..199 mirrors to 299..349, 299..349 mirrors to 149..199 (reverse strand).
    const out = reverseComplementRange(doc([cds()]), 149, 349)
    expect(out.features).toHaveLength(2)
    const kept = out.features!.find((f) => f.strand === 1)!
    const flipped = out.features!.find((f) => f.strand === -1)!
    expect(kept.locations).toEqual([{ start: 99, end: 148 }, { start: 350, end: 399 }])
    expect(flipped.locations).toEqual([{ start: 149, end: 199 }, { start: 299, end: 349 }])
    expect(covered(kept).length + covered(flipped).length).toBe(202)
    expect(new Set(out.features!.map((f) => f.id)).size).toBe(2)
    expect(out.features!.every((f) => f.name === 'cds1')).toBe(true)
  })

  it('an ordinary feature outside the range comes back unchanged, extra properties included', () => {
    const plain: Annotation = { id: 'f1', name: 'bla', type: 'CDS', start: 1999, end: 2099, strand: -1, color: '#abc', notes: { note: ['kept'] } }
    const out = reverseComplementRange(doc([plain]), 999, 1099)
    expect(out.features).toEqual([plain])
  })
})

describe('a source feature under a flip inside it (whole-app review 22.11.2026)', () => {
  const seq = 'ACGTTGCA'.repeat(250) // 2000 bp
  const source: Annotation = { id: 'src1', name: 'synthetic DNA construct', type: 'source', start: 0, end: seq.length - 1, strand: 1, forward: true }
  const gene: Annotation = { id: 'g1', name: 'gene', type: 'CDS', start: 0, end: seq.length - 1, strand: 1, forward: true }

  for (const circular of [true, false]) {
    it(`stays ONE feature under its own id (${circular ? 'circular' : 'linear'}), so what hides it by id still hides it`, () => {
      const out = reverseComplementRange({ sequence: seq, circular, features: [source] } as RcSequenceData, 1000, 1010)
      expect(out.features).toHaveLength(1)
      expect(out.features![0]).toMatchObject({ id: 'src1', start: 0, end: seq.length - 1, type: 'source' })
    })
  }

  it('a source the flip only partly covers is still cut at the flip (control), and so is a gene of full length', () => {
    const half: Annotation = { ...source, id: 'src2', end: 1004 }
    const cut = reverseComplementRange({ sequence: seq, circular: false, features: [half] } as RcSequenceData, 1000, 1010)
    expect(cut.features!.length).toBeGreaterThan(1)
    const geneOut = reverseComplementRange({ sequence: seq, circular: false, features: [gene] } as RcSequenceData, 1000, 1010)
    expect(geneOut.features!.length).toBe(3) // before the range, the flipped range on the other strand, behind it
  })

  it('the edit applies the hiding again, for a source that was cut into pieces with new ids', () => {
    const src = readFileSync(new URL('../editor/editActions.ts', import.meta.url), 'utf8')
    const edit = src.slice(src.indexOf('export function reverseComplementSelectionEdit'))
    expect(edit.indexOf('hideSyntheticConstructSource(editorName)')).toBeGreaterThan(edit.indexOf('updateEditor(store, editorName'))
  })
})
