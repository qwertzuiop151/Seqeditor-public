// Issue #120 — WHERE A BASE LETTER ACTUALLY LANDS inside its cell.
//
// This is the arithmetic model of OVE's base-letter placement, kept OUTSIDE the bundle so it can be
// asserted on (the same reason `rowHeights.spacer` has `rowSpacerHeight.test.ts` beside it: a number
// that lives only inside a patched dependency is a number nobody re-checks).
//
// OVE draws a whole chunk of `n` bases as ONE <text> with `lengthAdjust="spacing"`, so the glyphs
// keep their natural advance and the browser distributes the leftover between them:
//
//     x          = chunkX + fudge / 2
//     textLength = n * charWidth - fudge - textFudge          with fudge = charWidth - realCharWidth
//
// and `textLength` is the sum of all advances, i.e. n * advance + (n - 1) * spacing.
//
// OVE's own constants are realCharWidth = 8 and textFudge = 3 — a glyph advance of 8 px, hard-coded,
// which is true at no stage of our font-size control. Feeding the TRUE advance instead, with
// textFudge 0, makes every letter land dead centre in its cell: see `glyphCenterOffset`.
export interface ChunkConstants {
  /** What the placement believes a glyph's advance is. OVE: a hard 8. */
  realCharWidth: number
  /** The second constant subtracted from textLength. OVE: 3. */
  textFudge: number
}

/** OVE's own numbers, for the "before" side of the comparison. */
export const OVE_CHUNK_CONSTANTS: ChunkConstants = { realCharWidth: 8, textFudge: 3 }

/** The constants our patch supplies for a given true glyph advance. */
export function correctedConstants(advance: number): ChunkConstants {
  return { realCharWidth: advance, textFudge: 0 }
}

/** The two attributes OVE puts on the <text> element, relative to the chunk's own left edge. */
export function chunkTextLayout(
  n: number,
  charWidth: number,
  c: ChunkConstants,
): { xOffset: number; textLength: number } {
  const fudge = charWidth - c.realCharWidth
  return { xOffset: fudge / 2, textLength: Math.max(0, n * charWidth - fudge - c.textFudge) }
}

/**
 * How far the CENTRE of letter `k` sits from the centre of cell `k`, in px. Positive = right.
 *
 * Zero for every k is the whole requirement: the grid (selection, cut-site boxes, click
 * hit-testing) is computed straight from `charWidth`, so any non-zero value here is the drawn
 * letters disagreeing with everything else on the screen.
 */
export function glyphCenterOffset(
  k: number,
  n: number,
  charWidth: number,
  advance: number,
  c: ChunkConstants,
): number {
  const { xOffset, textLength } = chunkTextLayout(n, charWidth, c)
  // lengthAdjust="spacing": n advances + (n-1) gaps must sum to textLength.
  const spacing = n > 1 ? (textLength - n * advance) / (n - 1) : 0
  const drawnCentre = xOffset + k * (advance + spacing) + advance / 2
  return drawnCentre - (k * charWidth + charWidth / 2)
}
