// FB-24 — pure model behind the interactive custom-enzyme cut editor. NO React, NO
// DOM: maps between the two draggable cut arrows and the enzyme's snip offsets/overhang,
// so the geometry is unit-testable and the dialog stays a thin view.
//
// A "gap" is a position BETWEEN bases, measured from the left (= the start of the
// recognition site): gap 0 sits before the first base, gap L after the L-th base. A
// strand's cut gap IS its snip offset (bases from the site start) — exactly what
// buildEnzyme()/OVE store as top/bottomSnipOffset.
//
//   Type II  : the strand shown IS the recognition site; arrows range over [0, siteLen].
//   Type IIS : the enzyme cuts DOWNSTREAM, so we append a fixed N-spacer and the arrows
//              range over [siteLen, siteLen + SPACER]; the readout distance is gap-siteLen.

import { clamp } from '../util/num'

// N-spacer length shown after the site for Type IIS. 16 covers every common Type IIS
// (BtgZI is the deepest at 10/14, still < 16) without a growable-region UI.
export const TYPE2S_SPACER = 16

// A cut arrow's gap for each strand, measured from the site start.
export interface CutGaps {
  top: number
  bottom: number
}

/** Number of base cells the editor draws (site, plus the N-spacer for Type IIS). */
export function displayLength(siteLen: number, isType2S: boolean): number {
  return isType2S ? siteLen + TYPE2S_SPACER : siteLen
}

/** The gap range [min, max] an arrow may occupy. */
export function gapBounds(siteLen: number, isType2S: boolean): [number, number] {
  return isType2S ? [siteLen, siteLen + TYPE2S_SPACER] : [0, siteLen]
}

/** Snap a gap to an integer within the allowed range. */
export function clampGap(gap: number, siteLen: number, isType2S: boolean): number {
  const [lo, hi] = gapBounds(siteLen, isType2S)
  return clamp(Math.round(gap), lo, hi)
}

/** Sensible starting arrows: Type II blunt at the site end; Type IIS a BsaI-like 1/5. */
export function defaultGaps(siteLen: number, isType2S: boolean): CutGaps {
  return isType2S ? { top: siteLen + 1, bottom: siteLen + 5 } : { top: siteLen, bottom: siteLen }
}

/** Arrow gaps → the enzyme snip offsets buildEnzyme() expects (identity by design, but
 * the single place that names the coupling). */
export function gapsToOffsets(gaps: CutGaps): { topSnipOffset: number; bottomSnipOffset: number } {
  return { topSnipOffset: gaps.top, bottomSnipOffset: gaps.bottom }
}

/** The number shown in a strand's distance field: for Type IIS, nt DOWNSTREAM of the
 * site; for Type II, bases from the site start. */
export function gapToDistance(gap: number, siteLen: number, isType2S: boolean): number {
  return isType2S ? gap - siteLen : gap
}

/** Inverse of gapToDistance — lets the numeric field drive the arrow (bidirectional). */
export function distanceToGap(distance: number, siteLen: number, isType2S: boolean): number {
  return isType2S ? siteLen + distance : distance
}

export type OverhangKind = "5'" | "3'" | 'blunt'

// The overhang from the two cuts. Top cut LEFT of bottom (bottom > top) exposes a 5'
// overhang; bottom left of top a 3' overhang; same gap = blunt. (EcoRI top@1/bottom@5 →
// 4 nt 5' overhang — the textbook result.)
export function overhang(gaps: CutGaps): { length: number; kind: OverhangKind } {
  const d = gaps.bottom - gaps.top
  return { length: Math.abs(d), kind: d > 0 ? "5'" : d < 0 ? "3'" : 'blunt' }
}
