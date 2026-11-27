// BL-12 — A+T vs G+C counting, incl. the origin-wrap case (via selectedBases).
import { describe, expect, it } from 'vitest'
import { countAtGc } from './atgcContent'
import { selectedBases } from '../util/rangeGeometry'

describe('countAtGc', () => {
  it('counts A/T as AT and G/C as GC (case-insensitive)', () => {
    const r = countAtGc('ATGCatgc') // 4 AT, 4 GC
    expect(r.at).toBe(4)
    expect(r.gc).toBe(4)
    expect(r.gcPercent).toBeCloseTo(50)
  })

  it('counts U as AT (RNA)', () => {
    const r = countAtGc('AUUU')
    expect(r.at).toBe(4)
    expect(r.gc).toBe(0)
    expect(r.gcPercent).toBeCloseTo(0)
  })

  it('ignores ambiguity codes and gaps (GC% over unambiguous bases only)', () => {
    const r = countAtGc('GGCCNNNN--') // 4 GC, 0 AT, N/gap ignored
    expect(r.at).toBe(0)
    expect(r.gc).toBe(4)
    expect(r.gcPercent).toBeCloseTo(100)
  })

  it('returns null GC% for an empty / all-ambiguous string', () => {
    expect(countAtGc('').gcPercent).toBeNull()
    expect(countAtGc('NNN').gcPercent).toBeNull()
  })

  it('computes GC content over a normal linear selection', () => {
    const seq = 'ATGCAAATTTGGG' // 13 bp
    const bases = selectedBases(seq, { start: 0, end: 3 }) // "ATGC"
    const r = countAtGc(bases)
    expect(r.at).toBe(2)
    expect(r.gc).toBe(2)
    expect(r.gcPercent).toBeCloseTo(50)
  })

  it('computes GC content over an origin-wrapping (circular) selection', () => {
    const seq = 'ATGCAAATTTGGG' // 13 bp
    // end < start => wraps: bases [10..12] "GGG" + [0..2] "ATG" = "GGGATG"
    const bases = selectedBases(seq, { start: 10, end: 2 })
    expect(bases).toBe('GGGATG')
    const r = countAtGc(bases)
    expect(r.at).toBe(2) // A,T
    expect(r.gc).toBe(4) // G,G,G,G
    expect(r.gcPercent).toBeCloseTo((4 / 6) * 100)
  })
})
