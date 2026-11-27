// issue #217 — the Local structure profile as a plot: the window energies of windowFold.ts reduced to pixel columns by the shared
// window-series layer (lowest / mean / highest window per column), the whole-construct mean, the most structured window and the
// y-axis. Pure; the window is StructureProfileView.tsx.
import { bandsOfWindowSeries, type ProfileBand, type ProfilePoint } from '../profile/windowSeries'
import type { ProfileTick } from '../profile/WindowProfileChart'

/** Window sizes offered (nt). The folding time grows with the square of the window (window-fold-timing-probe.mjs: 10 kb in 0.24 s
 *  at 40 nt, 0.7 s at 60, 1.6 s at 100, 2.8 s at 150). */
export const STRUCTURE_WINDOW_SIZES = [40, 60, 100, 150] as const
export const DEFAULT_STRUCTURE_WINDOW = 60

export interface StructureProfile {
  window: number
  bands: ProfileBand[]
  /** Mean MFE over all windows, kcal/mol. */
  mean: number | null
  /** The most structured window (lowest MFE) and the least structured one. */
  lowest: ProfilePoint | null
  highest: ProfilePoint | null
}

export function structureProfile(energies: ArrayLike<number>, window: number, len: number, columns: number): StructureProfile {
  const positions = energies.length
  if (!positions || !len) return { window, bands: [], mean: null, lowest: null, highest: null }
  let sum = 0
  for (let k = 0; k < positions; k++) sum += energies[k]
  const series = bandsOfWindowSeries((k) => energies[k], positions, window, len, Math.max(1, Math.floor(columns)))
  return { window, bands: series.bands, mean: sum / positions, lowest: series.min, highest: series.max }
}

/** The y-axis: 0 kcal/mol at the top (no structure), the lowest window rounded down to the next tick at the bottom. */
export function structureAxis(lowest: number | null): { yTop: number; yBottom: number; ticks: ProfileTick[] } {
  const low = Math.min(lowest ?? 0, -1)
  const step = low >= -10 ? 2 : low >= -25 ? 5 : low >= -60 ? 10 : 20
  const yBottom = Math.floor(low / step) * step
  const ticks: ProfileTick[] = []
  for (let v = 0; v >= yBottom; v -= step) ticks.push({ value: v, label: v === 0 ? '0' : String(v) })
  return { yTop: 0, yBottom, ticks }
}
