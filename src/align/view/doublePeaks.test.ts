// Tests for Sanger chromatogram double-peak detection, Overview marks, and UI wiring (Issue #172).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DEFAULT_DOUBLE_PEAK_ENABLED,
  DEFAULT_DOUBLE_PEAK_THRESHOLD_PCT,
  clampDoublePeakThresholdPct,
  detectDoublePeaks,
  formatDoublePeakLabel,
} from './doublePeaks'
import { overviewMarks } from './overviewMarks'
import type { TraceData } from './types'
import type { Base } from './base-colors'

const BASE_SPACING = 12

/** Build a synthetic 4-channel Gaussian-like Sanger trace with `nBases` peaks spaced 12 samples apart. */
function makeSyntheticTrace(
  calls: Base[],
  extras: Array<{ baseIdx: number; channel: Base; height: number; shift?: number; width?: number }> = [],
  primaryHeights?: number[],
): TraceData {
  const totalSamples = (calls.length + 2) * BASE_SPACING
  const trace: Record<Base, number[]> = {
    A: new Array(totalSamples).fill(0),
    C: new Array(totalSamples).fill(0),
    G: new Array(totalSamples).fill(0),
    T: new Array(totalSamples).fill(0),
  }
  const peaks: number[] = []
  const addBell = (ch: number[], center: number, height: number, sigma = 2.0) => {
    const lo = Math.max(0, Math.floor(center - sigma * 4))
    const hi = Math.min(totalSamples - 1, Math.ceil(center + sigma * 4))
    for (let s = lo; s <= hi; s++) {
      const d = (s - center) / sigma
      ch[s] = Math.max(ch[s], Math.round(height * Math.exp(-0.5 * d * d)))
    }
  }
  calls.forEach((b, i) => {
    const center = (i + 1) * BASE_SPACING
    peaks.push(center)
    const h = primaryHeights?.[i] ?? 1000
    addBell(trace[b], center, h)
  })
  for (const e of extras) {
    const center = (e.baseIdx + 1) * BASE_SPACING + (e.shift ?? 0)
    addBell(trace[e.channel], center, e.height, e.width ?? 2.0)
  }
  return {
    A: trace.A,
    C: trace.C,
    G: trace.G,
    T: trace.T,
    peaks,
  }
}

describe('doublePeaks detector (#172)', () => {
  it('defaults to enabled at 25% threshold and clamps out-of-range inputs', () => {
    expect(DEFAULT_DOUBLE_PEAK_ENABLED).toBe(true)
    expect(DEFAULT_DOUBLE_PEAK_THRESHOLD_PCT).toBe(25)
    expect(clampDoublePeakThresholdPct(1)).toBe(5)
    expect(clampDoublePeakThresholdPct(120)).toBe(95)
    expect(clampDoublePeakThresholdPct(25.4)).toBe(25)
    expect(clampDoublePeakThresholdPct(Number.NaN)).toBe(25)
  })

  it('flags clean heterozygous peaks at >= 25% and ignores clean single peaks', () => {
    const calls: Base[] = ['A', 'C', 'G', 'T', 'A', 'C', 'G', 'T']
    const trace = makeSyntheticTrace(calls, [
      { baseIdx: 1, channel: 'T', height: 100 }, // 10% -> ignored
      { baseIdx: 3, channel: 'A', height: 240 }, // 24% -> below 25% default
      { baseIdx: 5, channel: 'G', height: 250 }, // 25% -> exact boundary -> flagged
      { baseIdx: 6, channel: 'A', height: 480, shift: 1 }, // 48% with 1-sample dye shift -> flagged
    ])
    const baseIndices = calls.map((_, i) => i)
    const hits = detectDoublePeaks({
      trace,
      alignedSeq: calls.join(''),
      baseIndices,
      isReversed: false,
      thresholdPct: 25,
    })

    expect(hits.map((h) => h.col)).toEqual([5, 6])
    expect(hits[0]).toMatchObject({ col: 5, primaryBase: 'C', secondaryBase: 'G' })
    expect(hits[0].ratio).toBeCloseTo(0.25, 2)
    expect(hits[1]).toMatchObject({ col: 6, primaryBase: 'G', secondaryBase: 'A' })
    expect(hits[1].ratio).toBeCloseTo(0.48, 2)
    expect(formatDoublePeakLabel(hits[1])).toBe('G/A (48% secondary peak)')

    // Raising threshold to 40% leaves only the 48% peak
    const strict = detectDoublePeaks({
      trace,
      alignedSeq: calls.join(''),
      baseIndices,
      isReversed: false,
      thresholdPct: 40,
    })
    expect(strict.map((h) => h.col)).toEqual([6])
  })

  it('rejects monotonic shoulders bleeding from a tall neighboring base', () => {
    const calls: Base[] = ['A', 'C', 'G', 'T', 'A', 'C']
    // Make base 2 (G) very wide/tall so its sloping G-tail leaks monotonically into base 1 (C)
    const trace = makeSyntheticTrace(calls, [
      { baseIdx: 2, channel: 'G', height: 2500, width: 4.5 },
    ])
    // Verify the G signal actually reaches >= 25% at the right edge of base 1's window
    const cCenter = trace.peaks[1]
    expect(trace.G[cCenter + 3]).toBeGreaterThan(250)

    const hits = detectDoublePeaks({
      trace,
      alignedSeq: calls.join(''),
      baseIndices: calls.map((_, i) => i),
      isReversed: false,
      thresholdPct: 25,
    })
    expect(hits).toEqual([])
  })

  it('ignores low-signal baseline dropout noise below the read noise floor', () => {
    const calls: Base[] = ['A', 'C', 'G', 'T', 'A', 'C', 'G']
    const primaryHeights = [1000, 1000, 1000, 40, 1000, 1000, 1000] // base 3 is 4% of median (below 8% floor)
    const trace = makeSyntheticTrace(
      calls,
      [{ baseIdx: 3, channel: 'A', height: 30 }], // 75% of 40, but deep in noise floor
      primaryHeights,
    )
    const hits = detectDoublePeaks({
      trace,
      alignedSeq: calls.join(''),
      baseIndices: calls.map((_, i) => i),
      isReversed: false,
      thresholdPct: 25,
    })
    expect(hits).toEqual([])
  })

  it('maps displayed bases accurately on reverse-complemented reads and skips gaps & origin seams', () => {
    // Raw trace calls: A, C, G, T, A -> revcomp displayed: T, A, C, G, T
    // Put a double peak on raw base 1 (raw primary C + raw secondary A = 50%):
    // In displayed revcomp orientation, raw C -> G and raw A -> T.
    const rawCalls: Base[] = ['A', 'C', 'G', 'T', 'A']
    const trace = makeSyntheticTrace(rawCalls, [
      { baseIdx: 1, channel: 'A', height: 500 },
    ])
    // Displayed sequence with a leading gap and an origin seam covering col 5
    const alignedSeq = '-TACGT'
    // baseIndices in displayed order map to raw peak indices [4, 3, 2, 1, 0]
    const baseIndices = [4, 3, 2, 1, 0]

    const hits = detectDoublePeaks({
      trace,
      alignedSeq,
      baseIndices,
      isReversed: true,
      thresholdPct: 25,
      seam: [5, 6],
    })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      col: 4, // col 0 is '-', col 1=T(4), col 2=A(3), col 3=C(2), col 4=G(1)
      primaryBase: 'G',
      secondaryBase: 'T',
    })
    expect(hits[0].ratio).toBeCloseTo(0.5, 2)
  })

  it('surfaces double peaks in overviewMarks alongside mismatches, gaps, and insertions', () => {
    const marks = overviewMarks('ACGTACGT', [
      {
        name: 'Clone1.ab1',
        alignedSeq: 'ACGTACGT',
        doublePeaks: [
          { col: 2, primaryBase: 'G', secondaryBase: 'A', ratio: 0.42, primaryHeight: 1000, secondaryHeight: 420 },
        ],
      },
    ])
    expect(marks.doublePeaks).toEqual([2])
    expect(marks.mismatches).toEqual([])
    const detail = marks.variantDetails.get(2)
    expect(detail).toEqual([
      { name: 'Clone1.ab1', ref: 'G', alt: 'A', kind: 'double-peak', ratio: 0.42 },
    ])
  })

  it('wires double-peak Overview markers, chromatogram highlights, and Blueprint gear settings popover', () => {
    const miniMapSrc = readFileSync(resolve(__dirname, 'MiniMap.tsx'), 'utf8')
    const panelSrc = readFileSync(resolve(__dirname, 'AlignmentPanel.tsx'), 'utf8')
    const chromSrc = readFileSync(resolve(__dirname, 'AlignedChromatogram.tsx'), 'utf8')

    expect(miniMapSrc).toContain('data-minimap-double-peak=')
    expect(miniMapSrc).toContain('double peak')
    expect(panelSrc).toContain('bp3-icon-cog')
    expect(panelSrc).toContain('Chromatogram double peaks')
    expect(panelSrc).toContain('data-aln-double-peak=')
    expect(chromSrc).toContain('doublePeaks')
  })
})
