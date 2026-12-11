// Tests for the unified plasmid map layout engine and SeqEditor annotation/cutsite adapters.
import { describe, expect, it } from 'vitest'
import {
  buildIntervals,
  compactRows,
  extentContains,
  inkOn,
  intervalOverlapsExtent,
  packLinearCallouts,
  packRadialCallouts,
  segmentExtent,
} from './ringTrackLayout'
import { annotationsToTrackSegments, cutMarksForEnzymes, cutsiteMarksToTrackMarkers } from './plasmidMapAdapter'
import type { MapAnnotation } from './annotations'
import type { Enzyme } from '../enzymes/enzymeTypes'

describe('ringTrackLayout', () => {
  it('builds circular and linear digest fragment intervals cleanly for 0, 1, and multiple cuts', () => {
    expect(buildIntervals([], 4850, true)).toEqual([])
    expect(buildIntervals([], 4850, false)).toEqual([])

    const oneCirc = buildIntervals([1370], 4850, true)
    expect(oneCirc).toHaveLength(1)
    expect(oneCirc[0]).toMatchObject({ from: 1370, to: 1370, span: 4850, wraps: true })

    const threeCirc = buildIntervals([2890, 520, 1370], 4850, true)
    expect(threeCirc.map((iv) => iv.span)).toEqual([850, 1520, 2480])
    expect(threeCirc[2]?.wraps).toBe(true)

    const threeLin = buildIntervals([2890, 520, 1370], 4850, false)
    expect(threeLin.map((iv) => iv.span)).toEqual([520, 850, 1520, 1960])
    expect(threeLin.every((iv) => !iv.wraps)).toBe(true)
  })

  it('compacts overlapping and origin-wrapping segments into the lowest free rows', () => {
    const segs = [
      { id: 'wrap', extent: segmentExtent({ start: 4600, end: 300, wraps: true }, 4850), row: 0 },
      { id: 'a', extent: segmentExtent({ start: 500, end: 1500 }, 4850), row: 3 },
      { id: 'b', extent: segmentExtent({ start: 1200, end: 2200 }, 4850), row: 5 },
      { id: 'c', extent: segmentExtent({ start: 2500, end: 3500 }, 4850), row: 4 },
    ]
    const packed = compactRows(segs, 4850, true, 10)
    expect(packed.get('wrap')).toBe(0)
    expect(packed.get('a')).toBe(0)
    expect(packed.get('b')).toBe(1)
    expect(packed.get('c')).toBe(0)
    expect(Math.max(...packed.values())).toBe(1)
  })

  it('packs 8 tightly clustered top markers without overlapping or leaving the viewport', () => {
    const inputs = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      angle: 0.05 + i * 0.04,
      width: 78,
    }))
    const res = packRadialCallouts(inputs, {
      cx: 260,
      cy: 220,
      rPinTip: 118,
      rElbow: 125,
      rLabel: 135,
      viewWidth: 520,
      viewHeight: 440,
      padX: 6,
      padY: 6,
      slotHeight: 16,
      minSlotHeight: 12.5,
    })
    expect(res.callouts).toHaveLength(8)
    for (const side of [1, -1] as const) {
      const col = res.callouts.filter((c) => c.side === side).sort((a, b) => a.y - b.y)
      for (let i = 1; i < col.length; i++) {
        expect(col[i]!.y - col[i - 1]!.y).toBeGreaterThanOrEqual(res.slotHeight - 0.1)
      }
    }
    for (const c of res.callouts) {
      expect(c.x0).toBeGreaterThanOrEqual(5.9)
      expect(c.x1).toBeLessThanOrEqual(520 - 5.9)
      expect(c.y).toBeGreaterThanOrEqual(6)
      expect(c.y).toBeLessThanOrEqual(434)
    }
  })

  it('packs linear callouts into non-overlapping horizontal rows', () => {
    const inputs = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, x: 80 + i * 28, width: 70 }))
    const res = packLinearCallouts(inputs, 6, 420, 4, 4)
    expect(res.callouts).toHaveLength(6)
    for (let r = 0; r < res.rows; r++) {
      const row = res.callouts.filter((c) => c.row === r).sort((a, b) => a.x0 - b.x0)
      for (let i = 1; i < row.length; i++) {
        expect(row[i]!.x0 - row[i - 1]!.x1).toBeGreaterThanOrEqual(3.5)
      }
    }
  })

  it('chooses high-contrast ink for light and dark feature fills', () => {
    expect(inkOn('#f3e26b').fill).toBe('#0b0e13')
    expect(inkOn('#1c3a6e').fill).toBe('#f5f8fc')
  })

  it('detects cut intersections and interval overlaps across origin-wrapping features', () => {
    const ext = segmentExtent({ start: 4700, end: 250, wraps: true }, 4850)
    expect(extentContains(ext, 100, 4850, true)).toBe(true)
    expect(extentContains(ext, 4800, 4850, true)).toBe(true)
    expect(extentContains(ext, 2000, 4850, true)).toBe(false)
    const [iv] = buildIntervals([4600, 400], 4850, true).filter((x) => x.wraps)
    expect(intervalOverlapsExtent(iv!, ext, 4850)).toBe(true)
  })
})

describe('plasmidMapAdapter', () => {
  it('maps SeqEditor annotations and digest enzymes into unified track segments and markers', () => {
    const anns: MapAnnotation[] = [
      {
        id: 'f1',
        name: 'GFP',
        type: 'CDS',
        kind: 'feature',
        start: 100,
        end: 399,
        forward: true,
        color: '#009e73',
        wraps: false,
        directionality: 'uni',
      },
      {
        id: 'f2',
        name: 'AmpR',
        type: 'CDS',
        kind: 'feature',
        start: 500,
        end: 899,
        forward: false,
        color: '#3b74c9',
        wraps: false,
        directionality: 'uni',
      },
    ]
    const segs = annotationsToTrackSegments(anns, [0, 0], 1000)
    expect(segs).toHaveLength(2)
    expect(segs[0]).toMatchObject({ name: 'GFP', start: 100, end: 400, direction: 'cw', kind: 'band' })
    expect(segs[1]).toMatchObject({ name: 'AmpR', start: 500, end: 900, direction: 'ccw', kind: 'band' })

    const seq = `${'A'.repeat(200)}GAATTC${'T'.repeat(300)}AAGCTT${'C'.repeat(488)}`
    const lib: Enzyme[] = [
      { name: 'EcoRI', site: 'gaattc', forwardRegex: 'gaattc', reverseRegex: 'gaattc', topSnipOffset: 1, bottomSnipOffset: 5 },
      { name: 'HindIII', site: 'aagctt', forwardRegex: 'aagctt', reverseRegex: 'aagctt', topSnipOffset: 1, bottomSnipOffset: 5 },
    ]
    const marks = cutMarksForEnzymes(seq, true, ['EcoRI', 'HindIII'], lib)
    expect(marks).toHaveLength(2)
    expect(marks.map((m) => m.name)).toEqual(['EcoRI', 'HindIII'])
    expect(marks.map((m) => m.position)).toEqual([201, 507])

    const markers = cutsiteMarksToTrackMarkers(marks)
    expect(markers).toHaveLength(2)
    expect(markers[0]?.label).toContain('EcoRI')
    expect(markers[1]?.label).toContain('HindIII')
  })

  it('does not double-count isoschizomers when both an enzyme and its alias exist in the library', () => {
    const seq = `${'A'.repeat(120)}GTGCAC${'T'.repeat(200)}GTGCAC${'C'.repeat(300)}`
    const lib: Enzyme[] = [
      { name: 'ApaLI', aliases: ['Alw44I'], site: 'gtgcac', forwardRegex: 'gtgcac', reverseRegex: 'gtgcac', topSnipOffset: 1, bottomSnipOffset: 5 },
      { name: 'Alw44I', aliases: ['ApaLI'], site: 'gtgcac', forwardRegex: 'gtgcac', reverseRegex: 'gtgcac', topSnipOffset: 1, bottomSnipOffset: 5 },
    ]
    const marks = cutMarksForEnzymes(seq, true, ['Alw44I'], lib)
    expect(marks).toHaveLength(2)
    expect(marks.every((m) => m.name === 'Alw44I' && m.cuts === 2)).toBe(true)
    const markers = cutsiteMarksToTrackMarkers(marks)
    expect(markers).toHaveLength(2)
    expect(markers.every((m) => !m.label.includes('+1'))).toBe(true)
  })
})
