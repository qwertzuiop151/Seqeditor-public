// BL-20 — sequence base font size = OVE row-view `charWidth` (pure helpers, no
// OVE/store imports).
//
// OVE persists its row-view character size in localStorage under the key
// "charWidth" and reads it back when its reducer initialises, so we reuse the
// EXACT same key: writing through OVE's `updateSequenceSpacing` action (see
// oveTranslation.ts / setCharWidth) both updates the live slice AND persists, and
// on the next app load OVE picks the stored value back up. OVE's stock default is
// 9; the author wants the letters bigger, so our default is bumped.

import { clamp } from '../util/num'
import { readString } from '../util/localStore'

export const CHAR_WIDTH_KEY = 'charWidth'
export const MIN_CHAR_WIDTH = 7
export const MAX_CHAR_WIDTH = 30
export const DEFAULT_CHAR_WIDTH = 13 // bumped up from OVE's stock 9
export const CHAR_WIDTH_STEP = 1

export function clampCharWidth(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_CHAR_WIDTH
  return clamp(Math.round(n), MIN_CHAR_WIDTH, MAX_CHAR_WIDTH)
}

// The persisted width, or null if nothing valid is stored (first run). Stored as a bare
// number string (OVE's own format), so it goes through readString, not readJSON.
export function readStoredCharWidth(): number | null {
  const raw = readString(CHAR_WIDTH_KEY, '')
  if (raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? clampCharWidth(n) : null
}

// The width to use right now: the persisted value if present, else the bumped
// default. Used both to seed the initial size at app init and as the control's
// fallback when the slice hasn't reported a value yet.
export function effectiveCharWidth(): number {
  return readStoredCharWidth() ?? DEFAULT_CHAR_WIDTH
}

// --- the LETTER SIZE that belongs to a cell width -------------------------------------------
//
// OVE draws a whole row-chunk as ONE <text> with `textLength = charWidth * n` and
// `lengthAdjust="spacing"`, so the glyphs keep their natural advance and the LEFTOVER of the cell
// becomes the gap between them:
//
//     gap = charWidth - GLYPH_ADVANCE_RATIO * fontSize
//
// GLYPH_ADVANCE_RATIO is measured, not assumed: OVE's stack is "Menlo, Monaco, monospace", which on
// this machine resolves to a face advancing 0.5498 em (constant across 7-40 px, measured in this
// exact Chromium with getComputedTextLength on a 40-char run).
//
// The old rule was `fontSize = max(11, charWidth * 1.15)`. Above charWidth 10 that is a UNIFORM
// ZOOM: letter and gap grow by the same factor, so the cell is filled 63.2 % at EVERY stage and
// raising the size never puts more air between the letters -- which is exactly what was reported
// (the space between the letters does not change at all). The whole ramp lived in the
// two-and-a-bit steps below the floor's crossover.
//
// So ramp the FILL FRACTION across the whole range instead: tight at the bottom (unchanged, that
// stage was right) and progressively airier towards the top, so letters AND gaps both grow, the
// gaps faster.
// CAUTION (issue #120, 2026-08-27): this is NOT the ratio the app draws with. Measured on the
// real row-view <text> inside the packaged build, the advance is **0.60223 em** -- "Menlo,
// Monaco, monospace" resolves to neither Menlo nor Monaco on Windows, and what the fallback
// turns out to be depends on the browser, the bundle's CSS and the machine. Anything that has to
// know how wide a glyph really is must MEASURE it (seqview/glyphMetrics.ts); this number only
// survives as the fallback for a context with no DOM.
// It is deliberately NOT corrected here: it is the parameter that produces the font sizes below,
// and those sizes were reviewed and accepted in v1.44.0. Changing it would resize every stage.
export const GLYPH_ADVANCE_RATIO = 0.5498
const FILL_AT_MIN = 0.864 // charWidth 7  -> 11.0 px: the bottom stage, unchanged, as asked
const FILL_AT_DEFAULT = 0.632 // charWidth 13 -> 14.9 px: the default stage, also unchanged
const FILL_AT_MAX = 0.46 // charWidth 30 -> 25.1 px letters with 16.2 px of air between them

// The ramp is linear on TWO segments, hinged at the DEFAULT width. That is not decoration: the
// bottom stage and the default stage are the two the author has already judged good, so they are
// pinned to the exact values the old rule produced (11.0 and 14.9 px), and the only thing that
// changes is what happens ABOVE the default -- where the old rule went flat and this one keeps
// opening up. Both segments keep `charWidth * fill` increasing, so a bigger stage is never a
// smaller letter.
export function letterFillFraction(charWidth: number): number {
  const cw = clampCharWidth(charWidth)
  if (cw <= DEFAULT_CHAR_WIDTH) {
    const t = (cw - MIN_CHAR_WIDTH) / (DEFAULT_CHAR_WIDTH - MIN_CHAR_WIDTH)
    return FILL_AT_MIN + t * (FILL_AT_DEFAULT - FILL_AT_MIN)
  }
  const t = (cw - DEFAULT_CHAR_WIDTH) / (MAX_CHAR_WIDTH - DEFAULT_CHAR_WIDTH)
  return FILL_AT_DEFAULT + t * (FILL_AT_MAX - FILL_AT_DEFAULT)
}

/** The base-letter font size (px) for a cell width. Rounded to 0.1 px -- finer than a device pixel,
 *  and it keeps the CSS variable short. */
export function letterFontSize(charWidth: number): number {
  const cw = clampCharWidth(charWidth)
  return Math.round(((cw * letterFillFraction(cw)) / GLYPH_ADVANCE_RATIO) * 10) / 10
}

/**
 * How far the pen moves from one letter to the next INSIDE the drawn `<text>`, in px — the glyph's
 * own advance, before OVE spreads the letters out onto the cell grid (issue #120).
 *
 * OVE hard-codes this as 8 px (`realCharWidth`), which is true for no stage of our font-size
 * control: the real advance is 8.2 px at the default width and ~13.8 px at the largest. That error
 * goes into both halves of OVE's text placement — the x offset of the chunk and its `textLength` —
 * so the letters walk away from their cells across each 100-base chunk and snap back at the next,
 * which is what the report "they sit a little too far left" describes. The grid itself (selection,
 * cut-site boxes, click hit-testing) was never wrong; only the glyphs were.
 */
export function glyphAdvance(charWidth: number): number {
  return GLYPH_ADVANCE_RATIO * letterFontSize(charWidth)
}

/** The gap left between two adjacent letters at this width, in px. Not used to draw anything --
 *  OVE's textLength does that -- but it is the quantity the ramp above is designed around, so the
 *  tests assert on it directly rather than on the font size it happens to produce. */
export function letterGap(charWidth: number): number {
  const cw = clampCharWidth(charWidth)
  return cw - GLYPH_ADVANCE_RATIO * letterFontSize(cw)
}

// The base row is a FIXED 15 px band in OVE (`rowHeights.sequence`), with the text baseline at
// 3/4 of it. A 25 px glyph in a 15 px band sticks ~10 px out of the top, into the feature/ORF
// tracks of the same row and into the reverse-strand line -- the letters "running into each other"
// that came with the bigger sizes. Grow the band with the glyph: cap height is ~0.72 em for this
// face and the baseline sits at height * 3/4, so height >= 0.72 * fontSize / 0.75 keeps the tallest
// letter inside. Never SHRINK below OVE's own 15, or every row of a small-stage document moves.
export const OVE_SEQUENCE_ROW_HEIGHT = 15
export function sequenceRowHeight(charWidth: number): number {
  return Math.max(OVE_SEQUENCE_ROW_HEIGHT, Math.ceil((letterFontSize(charWidth) * 0.72) / 0.75))
}
