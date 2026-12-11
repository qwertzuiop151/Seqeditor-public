// Unit tests for Issue #259: detecting clipped selected features on a Slide map selection slice
// and expanding the selection region cleanly to include the complete features.
import { describe, expect, it } from 'vitest'
import { sliceMapInput, type MapInput } from './linearMap'
import {
  clippedWarningLabel,
  expandedRegionForClippedFeatures,
  findClippedSelectedFeatures,
} from './expandClippedRegion'

function mkConstruct(length: number, features: { id: string; label: string; start: number; end: number }[]): MapInput {
  return {
    length,
    sequence: 'A'.repeat(length),
    warnings: [],
    features: features.map((f, index) => ({
      index,
      id: f.id,
      type: 'CDS',
      label: f.label,
      parts: f.start <= f.end
        ? [{ start: f.start, end: f.end, strand: 1 }]
        : [{ start: f.start, end: length, strand: 1 }, { start: 1, end: f.end, strand: 1 }],
      start: Math.min(f.start, f.end),
      end: Math.max(f.start, f.end),
      length: f.start <= f.end ? f.end - f.start + 1 : length - f.start + 1 + f.end,
      strand: 1,
      qualifiers: {},
      isPrimer: false,
    })),
  }
}

describe('Slide map clipped feature detection and expansion (#259)', () => {
  it('reproduces the pDK590 psaB case (256..8965 clips 5..2209 to 1954 bp) and expands back to 5..8965', () => {
    const full = mkConstruct(10005, [
      { id: 'f-psaB', label: 'psaB', start: 5, end: 2209 },
      { id: 'f-rps14', label: 'rps14', start: 2332, end: 2634 },
      { id: 'f-psbC', label: 'psbC', start: 7571, end: 8956 },
    ])
    const region = { start: 256, end: 8965, total: 10005 }
    const sliced = sliceMapInput(full, region.start, region.end)
    const on = new Set(sliced.features.map((f) => f.index))

    const clipped = findClippedSelectedFeatures(sliced.features, on, full)
    expect(clipped).toEqual([
      { id: 'f-psaB', label: 'psaB', shownBp: 1954, fullBp: 2205 },
    ])
    expect(clippedWarningLabel(clipped)).toBe('Clipped at selection edge: psaB (1,954 of 2,205 bp)')

    const expanded = expandedRegionForClippedFeatures(full, region, new Set(clipped.map((c) => c.id)))
    expect(expanded).toEqual({ start: 5, end: 8965, total: 10005 })

    const resliced = sliceMapInput(full, expanded!.start, expanded!.end)
    const psaB = resliced.features.find((f) => f.id === 'f-psaB')!
    expect(psaB.length).toBe(2205)
    expect(psaB.source?.partial).toBe(false)
  })

  it('expands both left and right edges, and handles circular origin-wrapping selections', () => {
    const full = mkConstruct(5000, [
      { id: 'f-wrap', label: 'oriGene', start: 4800, end: 300 },
      { id: 'f-right', label: 'tailGene', start: 900, end: 1400 },
    ])
    // Selection starts inside oriGene (4900) and ends inside tailGene (1100)
    const region = { start: 4900, end: 1100, total: 5000 }
    const sliced = sliceMapInput(full, region.start, region.end)
    const on = new Set(sliced.features.map((f) => f.index))
    const clipped = findClippedSelectedFeatures(sliced.features, on, full)
    expect(clipped.map((c) => c.id)).toEqual(['f-wrap', 'f-right'])

    const expanded = expandedRegionForClippedFeatures(full, region, new Set(clipped.map((c) => c.id)))
    expect(expanded).toEqual({ start: 4800, end: 1400, total: 5000 })
  })

  it('ignores unchecked clipped features', () => {
    const full = mkConstruct(10005, [
      { id: 'f-psaB', label: 'psaB', start: 5, end: 2209 },
      { id: 'f-rps14', label: 'rps14', start: 2332, end: 2634 },
    ])
    const sliced = sliceMapInput(full, 256, 4000)
    const rps14Idx = sliced.features.find((f) => f.id === 'f-rps14')!.index
    expect(findClippedSelectedFeatures(sliced.features, new Set([rps14Idx]), full)).toEqual([])
  })
})
