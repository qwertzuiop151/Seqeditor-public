// How ONE ROW OF BASES is drawn on a canvas in the alignment panel: the font, the height of the row,
// the grey of the letters, and the metrics that put a glyph in the middle of its column with the
// baseline where CSS puts it in a line box of that height. Moved out of AlignmentPanel.tsx on
// 11.11.2026 so the FASTQ reads window (src/reads/FastqReadsView.tsx) draws its rows with the SAME
// values instead of a copy of them: a read looks the same in both windows.

/** The row font of the panel. */
export const ROW_FONT = '13px monospace'
/** The height of a row of bases, px. */
export const ROW_H = 38
/** The letters of the reference row. */
export const COLOR_REF = '#94a3b8'
/** The letters of a read where it agrees with the construct. */
export const COLOR_MATCH = '#64748b'

let rowFont: { asc: number; desc: number; adv: number } | null = null

/** Ascent, descent and advance of the row font, measured once on the context given. */
export function rowFontMetrics(ctx: CanvasRenderingContext2D): { asc: number; desc: number; adv: number } {
  if (!rowFont) {
    ctx.font = ROW_FONT
    const m = ctx.measureText('A')
    rowFont = { asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent, adv: m.width }
  }
  return rowFont
}
