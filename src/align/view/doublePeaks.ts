// Pure Sanger chromatogram double-peak detection (Issue #172).
// Detects heterozygous / mixed-template secondary peaks strictly inside the aligned (trimmed)
// read bases using a configurable secondary/primary peak-height ratio (default 25%), with
// local-peak anti-shoulder filtering and a read-relative noise floor so flat baselines and
// adjacent-peak tails do not trigger false alarms.
import type { TraceData } from './types'
import { BASES, type Base } from './base-colors'
import { displayedChannels } from './chromatogramMath'
import { readJSON, writeJSON } from '../../util/localStore'

export const DEFAULT_DOUBLE_PEAK_ENABLED = true
export const DEFAULT_DOUBLE_PEAK_THRESHOLD_PCT = 25
export const MIN_DOUBLE_PEAK_THRESHOLD_PCT = 5
export const MAX_DOUBLE_PEAK_THRESHOLD_PCT = 95

const STORAGE_KEY = 'seqeditor.align.doublePeaks.v1'

export interface DoublePeakSettings {
  enabled: boolean
  /** Minimum secondary / primary peak height in percent (5..95, default 25). */
  thresholdPct: number
}

export function clampDoublePeakThresholdPct(pct: number): number {
  if (!Number.isFinite(pct)) return DEFAULT_DOUBLE_PEAK_THRESHOLD_PCT
  return Math.max(MIN_DOUBLE_PEAK_THRESHOLD_PCT, Math.min(MAX_DOUBLE_PEAK_THRESHOLD_PCT, Math.round(pct)))
}

export function loadDoublePeakSettings(): DoublePeakSettings {
  const raw = readJSON<Partial<DoublePeakSettings>>(STORAGE_KEY, {})
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_DOUBLE_PEAK_ENABLED,
    thresholdPct: typeof raw.thresholdPct === 'number'
      ? clampDoublePeakThresholdPct(raw.thresholdPct)
      : DEFAULT_DOUBLE_PEAK_THRESHOLD_PCT,
  }
}

export function saveDoublePeakSettings(s: DoublePeakSettings): void {
  writeJSON(STORAGE_KEY, {
    enabled: !!s.enabled,
    thresholdPct: clampDoublePeakThresholdPct(s.thresholdPct),
  })
}

export interface DoublePeakHit {
  /** 0-based column index in `alignedSeq`. */
  col: number
  /** Tallest trace channel at this base, in displayed strand orientation. */
  primaryBase: Base
  /** Second-tallest trace channel meeting the threshold, in displayed strand orientation. */
  secondaryBase: Base
  /** Secondary / primary height ratio in [0, 1]. */
  ratio: number
  primaryHeight: number
  secondaryHeight: number
}

/** Minimum absolute trace intensity (RFU) for a primary peak so blank baseline noise is ignored. */
const MIN_PRIMARY_ABS = 25
/** Minimum fraction of the read's median primary peak height so dead/dropout zones are ignored. */
const MIN_PRIMARY_MEDIAN_FRAC = 0.08

/**
 * Find the maximum intensity of channel `ch` within [center - halfWin, center + halfWin],
 * rejecting pure monotonic shoulders rising outside the window toward a taller neighboring peak.
 */
function localPeakHeight(ch: number[], center: number, halfWin: number, requireLocalPeak: boolean): number {
  const lo = Math.max(0, center - halfWin)
  const hi = Math.min(ch.length - 1, center + halfWin)
  if (lo > hi) return 0

  let bestIdx = lo
  let bestVal = ch[lo] ?? 0
  for (let i = lo + 1; i <= hi; i++) {
    const v = ch[i] ?? 0
    if (v > bestVal) {
      bestVal = v
      bestIdx = i
    }
  }
  if (!requireLocalPeak || bestVal <= 0) return bestVal

  // Anti-shoulder check: if the maximum sits on the window boundary and the trace keeps rising
  // strictly outside the window, this signal is the sloping shoulder of an adjacent peak, not
  // a secondary peak centered at this base.
  if (bestIdx === lo && lo > 0 && (ch[lo - 1] ?? 0) > bestVal) {
    // Allow if there is still an interior local maximum inside [lo+1, hi].
    let innerBest = 0
    for (let i = lo + 1; i <= hi; i++) {
      const v = ch[i] ?? 0
      const prev = ch[i - 1] ?? 0
      const next = i + 1 < ch.length ? (ch[i + 1] ?? 0) : 0
      if (v >= prev && v >= next && v > innerBest) innerBest = v
    }
    return innerBest
  }
  if (bestIdx === hi && hi + 1 < ch.length && (ch[hi + 1] ?? 0) > bestVal) {
    let innerBest = 0
    for (let i = lo; i < hi; i++) {
      const v = ch[i] ?? 0
      const prev = i > 0 ? (ch[i - 1] ?? 0) : 0
      const next = ch[i + 1] ?? 0
      if (v >= prev && v >= next && v > innerBest) innerBest = v
    }
    return innerBest
  }
  return bestVal
}

/**
 * Detect double peaks across all aligned (trimmed) bases of one chromatogram read.
 * Returns hits sorted by ascending alignment column index.
 */
export function detectDoublePeaks(opts: {
  trace: TraceData | null | undefined
  alignedSeq: string
  baseIndices: readonly number[] | undefined
  isReversed: boolean
  thresholdPct: number
  seam?: [number, number] | null
}): DoublePeakHit[] {
  const { trace, alignedSeq, baseIndices, isReversed, seam } = opts
  if (!trace || !trace.peaks.length || !baseIndices || !baseIndices.length) return []

  const ratioThreshold = clampDoublePeakThresholdPct(opts.thresholdPct) / 100
  const channels = displayedChannels(trace, isReversed)
  const peaks = trace.peaks

  // Map displayed non-gap base k -> alignment column
  const baseToCol: number[] = []
  for (let col = 0; col < alignedSeq.length; col++) {
    if (alignedSeq[col] !== '-') baseToCol.push(col)
  }
  const count = Math.min(baseToCol.length, baseIndices.length)
  if (count === 0) return []

  // First pass: measure primary heights across displayed bases to establish the read's noise floor.
  const entries: Array<{
    col: number
    sample: number
    halfWin: number
    primaryBase: Base
    primaryHeight: number
  }> = []
  const primaryHeights: number[] = []

  for (let k = 0; k < count; k++) {
    const col = baseToCol[k]
    if (seam && col >= seam[0] && col < seam[1]) continue
    const bIdx = baseIndices[k]
    const sample = peaks[bIdx]
    if (sample == null || sample < 0) continue

    const prevSample = bIdx > 0 ? peaks[bIdx - 1] : undefined
    const nextSample = bIdx + 1 < peaks.length ? peaks[bIdx + 1] : undefined
    const dPrev = prevSample != null ? Math.abs(sample - prevSample) : 12
    const dNext = nextSample != null ? Math.abs(nextSample - sample) : 12
    const spacing = Math.min(dPrev, dNext)
    const halfWin = Math.max(1, Math.min(3, Math.floor(spacing * 0.25)))

    let primaryBase: Base = 'A'
    let primaryHeight = -1
    for (const base of BASES) {
      const h = localPeakHeight(channels[base], sample, halfWin, false)
      if (h > primaryHeight) {
        primaryHeight = h
        primaryBase = base
      }
    }
    if (primaryHeight > 0) {
      primaryHeights.push(primaryHeight)
      entries.push({ col, sample, halfWin, primaryBase, primaryHeight })
    }
  }

  if (primaryHeights.length === 0) return []
  primaryHeights.sort((a, b) => a - b)
  const medianPrimary = primaryHeights[Math.floor(primaryHeights.length / 2)]
  const minPrimary = Math.max(MIN_PRIMARY_ABS, medianPrimary * MIN_PRIMARY_MEDIAN_FRAC)

  const hits: DoublePeakHit[] = []
  for (const e of entries) {
    if (e.primaryHeight < minPrimary) continue
    let secondaryBase: Base | null = null
    let secondaryHeight = 0
    for (const base of BASES) {
      if (base === e.primaryBase) continue
      const h = localPeakHeight(channels[base], e.sample, e.halfWin, true)
      if (h > secondaryHeight) {
        secondaryHeight = h
        secondaryBase = base
      }
    }
    if (!secondaryBase || secondaryHeight <= 0) continue
    const ratio = secondaryHeight / e.primaryHeight
    if (ratio >= ratioThreshold) {
      hits.push({
        col: e.col,
        primaryBase: e.primaryBase,
        secondaryBase,
        ratio,
        primaryHeight: e.primaryHeight,
        secondaryHeight,
      })
    }
  }

  hits.sort((a, b) => a.col - b.col)
  return hits
}

/** Concise label for tooltips: e.g. "A/G (42% secondary peak)". */
export function formatDoublePeakLabel(hit: Pick<DoublePeakHit, 'primaryBase' | 'secondaryBase' | 'ratio'>): string {
  return `${hit.primaryBase}/${hit.secondaryBase} (${Math.round(hit.ratio * 100)}% secondary peak)`
}
