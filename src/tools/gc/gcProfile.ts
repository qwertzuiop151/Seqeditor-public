// issue #50 — LOCAL GC content along a construct, the way SnapGene shows it: a sliding window walked
// over the sequence so GC-rich and GC-poor stretches stand out, instead of one number for the whole
// molecule (that already lives in the selection status bar).
//
// RESOLUTION (user, 2026-07-25): EVERY window position is evaluated, always. An earlier version
// sampled one window per plotted pixel, which silently dropped exactly what a small window is for —
// a 20 nt dip between two sample points simply wasn't drawn. Instead the full series is aggregated
// per pixel column into min / mean / max, so a narrow dip still reaches the plot as a downward
// spike. Walking every window is affordable because the counts roll (O(sequence length), not
// O(length × window)).
//
// Pure and unit-tested; the chart lives in GcProfileView.tsx.
import { gcFractionOfKnown } from '../../util/dna'
import { bandsOfWindowSeries, type ProfileBand } from '../profile/windowSeries'

/** Window sizes offered in the UI. 20–30 nt is the range the request named — the scale at which a
 *  primer-sized stretch is judged; the wider ones are for seeing domain-scale structure. */
export const GC_WINDOW_SIZES = [20, 25, 30, 50, 100, 200] as const
export const DEFAULT_GC_WINDOW = 25

/** GC fraction (0..1) of a stretch. Only G/C count as GC and only A/C/G/T/U as scorable, so an
 *  N-run neither inflates nor deflates the value — it just contributes less to the denominator.
 *  Returns null for a stretch with nothing scorable at all. */
export const gcFraction = gcFractionOfKnown

export interface GcProfilePoint {
  /** 1-based centre of the window, in the coordinates the editor shows. */
  position: number
  /** GC fraction 0..1, or null where the window held nothing scorable. */
  gc: number | null
}

/** One plotted column: the range of GC values of all windows that fall in it. Drawing min..max as a
 *  band (with the mean as the line) is what keeps a narrow dip visible after downsampling. */
export type GcBand = ProfileBand

export interface GcProfile {
  window: number
  /** Aggregated for display, one entry per pixel column (never more than `columns`). */
  bands: GcBand[]
  /** Whole-molecule GC (the flat reference the local values swing around). */
  overall: number | null
  /** The single lowest / highest window in the WHOLE series (not just the plotted columns). */
  min: GcProfilePoint | null
  max: GcProfilePoint | null
  /** How many window positions were evaluated. */
  evaluated: number
}

const isGc = (c: number) => c === 71 || c === 67 || c === 103 || c === 99 // G C g c
const isScorable = (c: number) => {
  const l = c | 32
  return l === 97 || l === 99 || l === 103 || l === 116 || l === 117 // a c g t u
}

/**
 * Sliding-window GC across the whole sequence, aggregated into at most `columns` plot columns.
 *
 * A CIRCULAR molecule is walked across the origin (the window wraps), because on a plasmid the
 * origin is an arbitrary cut point and a dip there would be an artefact of where the file starts.
 * A LINEAR one keeps whole windows only, so the ends are not reported from half-length windows that
 * are noisier than everything else on the plot.
 */
export function gcProfile(
  sequence: string,
  window = DEFAULT_GC_WINDOW,
  opts: { circular?: boolean; columns?: number } = {},
): GcProfile {
  const seq = sequence.toUpperCase()
  const len = seq.length
  const w = Math.max(2, Math.min(window, len || 2))
  const columns = Math.max(1, Math.floor(opts.columns ?? 1000))
  if (!len) return { window: w, bands: [], overall: null, min: null, max: null, evaluated: 0 }

  const circular = !!opts.circular
  const positions = circular ? len : Math.max(1, len - w + 1)
  const text = circular ? seq + seq.slice(0, w) : seq

  // Rolling counts: add the base entering the window, drop the one leaving it.
  let gc = 0
  let scorable = 0
  for (let i = 0; i < w; i++) {
    const c = text.charCodeAt(i)
    if (isScorable(c)) {
      scorable++
      if (isGc(c)) gc++
    }
  }

  // One value per window start, rolled; the reduction to plot columns is the shared layer (../profile/windowSeries.ts).
  const values = new Float64Array(positions)
  for (let start = 0; start < positions; start++) {
    if (start > 0) {
      const out = text.charCodeAt(start - 1)
      if (isScorable(out)) {
        scorable--
        if (isGc(out)) gc--
      }
      const inc = text.charCodeAt(start + w - 1)
      if (isScorable(inc)) {
        scorable++
        if (isGc(inc)) gc++
      }
    }
    values[start] = scorable === 0 ? NaN : gc / scorable
  }
  const series = bandsOfWindowSeries((k) => (Number.isNaN(values[k]) ? null : values[k]), positions, w, len, columns)
  const bands: GcBand[] = series.bands
  const min: GcProfilePoint | null = series.min && { position: series.min.position, gc: series.min.value }
  const max: GcProfilePoint | null = series.max && { position: series.max.position, gc: series.max.value }

  return { window: w, bands, overall: gcFraction(seq), min, max, evaluated: positions }
}

// The click-to-select window and the nearest column are the shared ones (one definition for every window profile).
export { windowRangeAt, nearestBand } from '../profile/windowSeries'
