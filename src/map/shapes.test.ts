import { describe, it, expect } from 'vitest'
import {
  arrowPath,
  niceTickStep,
  splitAcrossOrigin,
  shapeKindFor,
  thinLinePath,
  ringThicknessForShape,
  ringOffsetForThickness,
  fitLabel,
} from './shapes'

describe('splitAcrossOrigin', () => {
  it('returns a single half-open span for a normal feature', () => {
    expect(splitAcrossOrigin(10, 20, 100)).toEqual([{ from: 10, to: 21 }])
  })
  it('splits a wrapping feature into tail + head', () => {
    expect(splitAcrossOrigin(90, 4, 100)).toEqual([
      { from: 90, to: 100 },
      { from: 0, to: 5 },
    ])
  })
})

describe('arrowPath', () => {
  it('produces a closed path', () => {
    const d = arrowPath(0, 100, 0, 18, true, 7)
    expect(d).toMatch(/^M /)
    expect(d.trim().endsWith('Z')).toBe(true)
  })
  it('points the head in opposite directions per strand', () => {
    const fwd = arrowPath(0, 100, 0, 18, true, 7)
    const rev = arrowPath(0, 100, 0, 18, false, 7)
    expect(fwd).not.toBe(rev)
  })
})

describe('shapeKindFor', () => {
  it('maps a source-type feature to a thin line', () => {
    expect(shapeKindFor({ type: 'source', kind: 'feature' })).toBe('thin-line')
    expect(shapeKindFor({ type: 'SOURCE' })).toBe('thin-line')
  })
  it('FB-5b: primers use the SAME block-arrow (rectangle+triangle) as features, matching the Sequence View', () => {
    expect(shapeKindFor({ kind: 'primer' })).toBe('block-arrow')
    expect(shapeKindFor({ type: 'primer_bind' })).toBe('block-arrow')
    expect(shapeKindFor({ type: 'Primer', kind: 'feature' })).toBe('block-arrow')
  })
  it('maps CDS to a full block arrow', () => {
    expect(shapeKindFor({ type: 'cds', kind: 'feature' })).toBe('block-arrow')
    expect(shapeKindFor({ type: 'CDS' })).toBe('block-arrow')
  })
  it('maps miscellaneous / unknown feature types to a block arrow', () => {
    expect(shapeKindFor({ type: 'misc_feature', kind: 'feature' })).toBe('block-arrow')
    expect(shapeKindFor({ type: 'promoter' })).toBe('block-arrow')
    expect(shapeKindFor({})).toBe('block-arrow')
  })
})

describe('thinLinePath', () => {
  it('produces a strokable path with a chevron at the tip (forward)', () => {
    const d = thinLinePath(0, 100, 9, true, 7)
    expect(d).toMatch(/^M /)
    // chevron apex at the forward tip x1=100
    expect(d).toContain('L 100 9')
    expect(d).not.toContain('Z') // stroked, not filled/closed
  })
  it('puts the chevron apex at x0 for reverse strand', () => {
    const d = thinLinePath(0, 100, 9, false, 7)
    expect(d).toContain('L 0 9')
  })
  it('interrupts the body around a label gap', () => {
    const withGap = thinLinePath(0, 100, 9, true, 7, { start: 30, end: 60 })
    const noGap = thinLinePath(0, 100, 9, true, 7)
    // The gap splits the body into two Move segments -> more subpaths.
    const countM = (s: string) => (s.match(/M /g) ?? []).length
    expect(countM(withGap)).toBeGreaterThan(countM(noGap))
    expect(withGap).toContain('L 30 9')
    expect(withGap).toContain('M 60 9')
  })
})

describe('ring thickness helpers (circular thin arcs)', () => {
  it('gives block arrows the full ring height and the thin source line less', () => {
    expect(ringThicknessForShape('block-arrow', 12)).toBe(12)
    expect(ringThicknessForShape('thin-line', 12)).toBeLessThan(12)
  })
  it('centers a thin arc inside the ring band', () => {
    const t = ringThicknessForShape('thin-line', 12)
    const off = ringOffsetForThickness(12, t)
    expect(off).toBeCloseTo((12 - t) / 2)
    // band stays within [0, ringH]
    expect(off + t).toBeLessThanOrEqual(12)
  })
})

describe('niceTickStep', () => {
  it('rounds to 1/2/5 * 10^n buckets', () => {
    expect(niceTickStep(80, 8)).toBe(10) // raw 10
    expect(niceTickStep(800, 8)).toBe(100)
    expect(niceTickStep(2000, 8)).toBe(200) // raw 250 -> 200
    expect(niceTickStep(4000, 8)).toBe(500) // raw 500 -> 500
  })
  it('never returns zero', () => {
    expect(niceTickStep(0)).toBe(1)
  })
})

describe('fitLabel (issue #20 — always show name, truncate to fit)', () => {
  it('returns the full name when it fits', () => {
    expect(fitLabel('AmpR', 200)).toBe('AmpR')
  })
  it('truncates with an ellipsis when too long', () => {
    const out = fitLabel('very_long_feature_name', 40)
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThan('very_long_feature_name'.length)
  })
  it('returns empty only when the block is too narrow for any glyph', () => {
    expect(fitLabel('X', 4)).toBe('')
  })
})

// Newcomer audit 2026-10-10: ring labels were 373, 746, 1,119 … (12 equal divisions), then 22
// crowded labels at 200 bp. Round steps, never more than 12 labels.
import { ringTickStep } from './shapes'
describe('ringTickStep', () => {
  it('gives round steps and at most 12 labels over typical lengths', () => {
    for (const len of [195, 1200, 4477, 7282, 11000, 25000, 494000]) {
      const step = ringTickStep(len)
      expect(len / step).toBeLessThanOrEqual(12)
      expect(String(step)).toMatch(/^[125]0*$/)
    }
    expect(ringTickStep(4477)).toBe(500)
  })
})
