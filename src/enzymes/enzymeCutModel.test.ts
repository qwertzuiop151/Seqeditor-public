import { describe, it, expect } from 'vitest'
import {
  TYPE2S_SPACER,
  displayLength,
  gapBounds,
  clampGap,
  defaultGaps,
  gapsToOffsets,
  gapToDistance,
  distanceToGap,
  overhang,
} from './enzymeCutModel'

describe('enzymeCutModel (FB-24)', () => {
  describe('displayLength / gapBounds', () => {
    it('Type II shows just the site; arrows span the whole site', () => {
      expect(displayLength(6, false)).toBe(6)
      expect(gapBounds(6, false)).toEqual([0, 6])
    })
    it('Type IIS appends the N-spacer; arrows live in the spacer', () => {
      expect(displayLength(6, true)).toBe(6 + TYPE2S_SPACER)
      expect(gapBounds(6, true)).toEqual([6, 6 + TYPE2S_SPACER])
    })
  })

  describe('clampGap', () => {
    it('snaps + clamps into the Type II range', () => {
      expect(clampGap(-3, 6, false)).toBe(0)
      expect(clampGap(99, 6, false)).toBe(6)
      expect(clampGap(2.4, 6, false)).toBe(2)
    })
    it('keeps a Type IIS arrow inside the spacer', () => {
      expect(clampGap(0, 6, true)).toBe(6) // can't cut before the site ends
      expect(clampGap(999, 6, true)).toBe(6 + TYPE2S_SPACER)
    })
  })

  describe('defaultGaps', () => {
    it('Type II defaults to a blunt cut at the site end', () => {
      expect(defaultGaps(6, false)).toEqual({ top: 6, bottom: 6 })
      expect(overhang(defaultGaps(6, false))).toEqual({ length: 0, kind: 'blunt' })
    })
    it('Type IIS defaults to a BsaI-like 1/5', () => {
      expect(defaultGaps(6, true)).toEqual({ top: 7, bottom: 11 })
    })
  })

  describe('gapsToOffsets', () => {
    it('arrow gaps ARE the snip offsets buildEnzyme wants', () => {
      expect(gapsToOffsets({ top: 7, bottom: 11 })).toEqual({ topSnipOffset: 7, bottomSnipOffset: 11 })
    })
  })

  describe('distance <-> gap (bidirectional field)', () => {
    it('Type II: distance is the raw offset', () => {
      expect(gapToDistance(1, 6, false)).toBe(1)
      expect(distanceToGap(1, 6, false)).toBe(1)
    })
    it('Type IIS: distance is measured past the site', () => {
      expect(gapToDistance(7, 6, true)).toBe(1) // BsaI top cut = 1 nt downstream
      expect(gapToDistance(11, 6, true)).toBe(5) // bottom = 5 nt downstream
      expect(distanceToGap(5, 6, true)).toBe(11)
    })
    it('round-trips', () => {
      for (const t2s of [false, true]) {
        for (const gap of [6, 7, 11, 20]) {
          expect(distanceToGap(gapToDistance(gap, 6, t2s), 6, t2s)).toBe(gap)
        }
      }
    })
  })

  describe('overhang', () => {
    it('EcoRI (top@1, bottom@5) is a 4-nt 5-prime overhang', () => {
      expect(overhang({ top: 1, bottom: 5 })).toEqual({ length: 4, kind: "5'" })
    })
    it("bottom left of top is a 3-prime overhang", () => {
      expect(overhang({ top: 5, bottom: 1 })).toEqual({ length: 4, kind: "3'" })
    })
    it('equal gaps are blunt', () => {
      expect(overhang({ top: 3, bottom: 3 })).toEqual({ length: 0, kind: 'blunt' })
    })
  })
})
