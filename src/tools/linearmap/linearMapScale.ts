// Shared physical scale math (cm per kb) and persistence for PowerPoint linear maps
// (both OGDRAW linear and Boxes to scale) so single-construct sizing and multi-construct
// stacking agree to the EMU.
import { readJSON, writeJSON } from '../../util/localStore'
import { formatNumber } from '../../util/formatNumber'

export const EMU_PER_IN = 914400
export const EMU_PER_CM = 360000 // exact: 914400 / 2.54
export const EMU_PER_PT = 12700  // exact: 914400 / 72
export const SLIDE_W_EMU = 12192000 // 16:9 widescreen = 13.333 in = 33.867 cm
export const SLIDE_W_CM = SLIDE_W_EMU / EMU_PER_CM

/** Fixed physical conversion for OGDRAW linear pages (1200 OGDRAW pt = 1 slide width = 12,192,000 EMU). */
export const OGDRAW_PAGE_W = 1200
export const OGDRAW_MARGIN_PT = 44
export const OGDRAW_EMU_PER_PT = SLIDE_W_EMU / OGDRAW_PAGE_W // 10,160 EMU (0.8 PowerPoint pt)
export const OGDRAW_PT_PER_CM = EMU_PER_CM / OGDRAW_EMU_PER_PT // 35.43307... OGDRAW pt per cm
export const OGDRAW_MAX_USABLE_CM = (OGDRAW_PAGE_W - 2 * OGDRAW_MARGIN_PT) / OGDRAW_PT_PER_CM // ~31.38 cm

/** Usable sequence width on a full 16:9 slide in Boxes-to-scale mode (margin 0.45 in + stub 0.40 in each side). */
export const BOXES_MARGIN_IN = 0.45
export const BOXES_STUB_IN = 0.40
export const BOXES_X0_EMU = Math.round((BOXES_MARGIN_IN + BOXES_STUB_IN) * EMU_PER_IN) // 777,240 EMU
export const BOXES_MAX_MAP_EMU = SLIDE_W_EMU - 2 * BOXES_X0_EMU // 10,637,520 EMU
export const BOXES_MAX_USABLE_CM = BOXES_MAX_MAP_EMU / EMU_PER_CM // ~29.55 cm

export const MIN_SCALE_CM_PER_KB = 0.01

export type ScaleMode = 'fit' | 'fixed'

export interface StoredScale {
  mode: ScaleMode
  cmPerKb: number | null
}

const SCALE_STORAGE_KEY = 'seqeditor.linearMap.scale.v1'

export function loadStoredScale(): StoredScale {
  const raw = readJSON<Partial<StoredScale>>(SCALE_STORAGE_KEY, {})
  const mode: ScaleMode = raw.mode === 'fixed' ? 'fixed' : 'fit'
  const cmPerKb = typeof raw.cmPerKb === 'number' && Number.isFinite(raw.cmPerKb) && raw.cmPerKb >= MIN_SCALE_CM_PER_KB
    ? raw.cmPerKb
    : null
  return { mode, cmPerKb }
}

export function saveStoredScale(s: StoredScale): void {
  writeJSON(SCALE_STORAGE_KEY, s)
}

/** Exact cm/kb so that a construct of `maxLengthBp` fills `maxUsableCm`. */
export function fitScaleCmPerKb(maxLengthBp: number, maxUsableCm: number): number {
  const kb = Math.max(1, maxLengthBp) / 1000
  return maxUsableCm / kb
}

/** Physical sequence width in cm on the PowerPoint slide for `lengthBp` at `scaleCmPerKb`. */
export function mapWidthCm(lengthBp: number, scaleCmPerKb: number): number {
  return (Math.max(1, lengthBp) / 1000) * scaleCmPerKb
}

/** Usable sequence width in OGDRAW page points for `lengthBp` at `scaleCmPerKb`. */
export function usableOgdrawPt(lengthBp: number, scaleCmPerKb: number): number {
  return mapWidthCm(lengthBp, scaleCmPerKb) * OGDRAW_PT_PER_CM
}

/** Sequence width in PowerPoint EMUs for `lengthBp` at `scaleCmPerKb`. */
export function mapWidthEmu(lengthBp: number, scaleCmPerKb: number): number {
  return Math.round(mapWidthCm(lengthBp, scaleCmPerKb) * EMU_PER_CM)
}

/** Round a fitted cm/kb to a clean starting number when the user switches from Fit slide to Fixed scale. */
export function roundNiceScale(cmPerKb: number): number {
  if (!Number.isFinite(cmPerKb) || cmPerKb <= MIN_SCALE_CM_PER_KB) return 1
  if (cmPerKb >= 20) return Math.round(cmPerKb)
  if (cmPerKb >= 5) return Math.round(cmPerKb * 2) / 2
  if (cmPerKb >= 1) return Math.round(cmPerKb * 10) / 10
  return Math.max(MIN_SCALE_CM_PER_KB, Math.round(cmPerKb * 100) / 100)
}

/** Format a cm/kb scale value concisely for the toolbar readout. */
export function formatScaleCmPerKb(cmPerKb: number): string {
  if (cmPerKb >= 10) return cmPerKb.toFixed(1)
  if (cmPerKb >= 1) return cmPerKb.toFixed(2).replace(/0$/, '')
  return cmPerKb.toFixed(2)
}

/** Choose a clean 1-2-5 scale-bar length in bp (roughly 15-30% of the longest construct). */
export function chooseScaleBarBp(maxLengthBp: number): number {
  const target = Math.max(10, maxLengthBp * 0.22)
  const exp = Math.floor(Math.log10(target))
  const base = Math.pow(10, exp)
  const candidates = [1, 2, 5, 10].map((m) => Math.round(m * base))
  let best = candidates[0]
  let bestDist = Infinity
  for (const c of candidates) {
    if (c > maxLengthBp * 0.8) continue
    const d = Math.abs(Math.log(c / target))
    if (d < bestDist) {
      bestDist = d
      best = c
    }
  }
  return Math.max(10, Math.min(maxLengthBp, best))
}

/** Human label for a shared scale bar (e.g. "500 bp", "1 kb", "2 kb"). */
export function formatScaleBarLabel(bp: number): string {
  if (bp >= 1000 && bp % 1000 === 0) return `${formatNumber(bp / 1000)} kb`
  return `${formatNumber(bp)} bp`
}
