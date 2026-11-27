
// ── Constants ──────────────────────────────────────────────────────────────────
export const CHROM_H = 220
export const COV_H = 25
export const MINIMAP_DEFAULT_H = 100
export const PANEL_BG = '#0b0d16'
/** The chromatogram strip — the darker band it always had, one colour across its whole width. */
export const CHROM_BG = '#06080f'
export const RULER_H = 26
export const FEAT_LANE_H = 20
export const FEAT_HEADER_H = 22

// ── Ruler helpers ──────────────────────────────────────────────────────────────
export const NICE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]

export function rulerStep(chPx: number): number {
  const minStep = 60 / chPx
  return NICE_STEPS.find(s => s >= minStep) ?? 50000
}

/**
 * The ruler's ticks within the columns [fromCol, toCol] of the view: the columns that stand at a
 * construct position divisible by `step`.
 *
 * ONLY THE VISIBLE WINDOW. The ruler used to make a tick for every such column of the whole
 * alignment, two elements each, and to make them all again at every zoom step: 72,756 elements for a
 * 364 kb genome at 100 %, 363,788 at 600 % (whole-app review 22.11.2026), where the window holds
 * about thirty. The rows and the feature track were windowed already; the ruler now takes the same
 * window.
 */
export function rulerTicks(alignedToRef: number[], step: number, fromCol: number, toCol: number): { col: number; refPos: number }[] {
  const out: { col: number; refPos: number }[] = []
  const last = Math.min(toCol, alignedToRef.length - 1)
  for (let col = Math.max(0, fromCol); col <= last; col++) {
    const refPos = alignedToRef[col]
    if (refPos > 0 && refPos % step === 0) out.push({ col, refPos })
  }
  return out
}

/** Columns kept ready beyond either edge of the scroller, so nothing pops in at the edge. */
export const VIEW_OVERSCAN_COLS = 48

/**
 * The column window the panel draws: what the scroller shows, plus the overscan, snapped outward to
 * blocks of `chunk` columns (so it changes only when the view crosses a block edge).
 *
 * A function of the scroll position AND THE SCROLLER'S WIDTH. It was only worked out again on scroll
 * and zoom, so after the window got wider (maximise, a wider app window, a document window restored
 * from minimised, where the width was 0) the rows stayed blank beyond the old window until the next
 * scroll (whole-app review 22.11.2026). The panel now also works it out when the scroller's size changes.
 */
export function columnWindow(scrollLeft: number, clientWidth: number, chPx: number, chunk: number): { start: number; end: number } {
  const px = chPx || 1
  const start = Math.max(0, Math.floor((scrollLeft / px - VIEW_OVERSCAN_COLS) / chunk) * chunk)
  const end = Math.ceil(((scrollLeft + clientWidth) / px + VIEW_OVERSCAN_COLS) / chunk) * chunk - 1
  return { start, end }
}

export function fmtPos(n: number, step: number): string {
  if (step < 1000) return String(n)
  return n >= 1000
    ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`
    : String(n)
}

/**
 * The columns a read row spans: its first base to its last, [0, -1] for a row without bases.
 *
 * It used to be a "dense core" that began only where 5 bases stood in a row, so an indel within the
 * first or last 4 aligned bases of a read was treated as flank: not drawn, not counted on the
 * reference row and not in the Overview, while the read's own line said "1 gap" (review 2026-11-03).
 * Sparse junk at a read end is not a reason to hide a real difference; it is the aligner's job not to
 * produce it.
 */
export function readExtent(seq: string): [number, number] {
  let first = 0
  while (first < seq.length && seq[first] === '-') first++
  let last = seq.length - 1
  while (last >= first && seq[last] === '-') last--
  return first > last ? [0, -1] : [first, last]
}

/**
 * Identity in percent for display, TRUNCATED to one decimal: a read with mismatches is never shown as
 * "100.0 %" (0.9997 -> "99.9"). Rounding printed 100.0 % beside "4 mismatches" (review 2026-11-03).
 */
export function formatIdentityPercent(identity: number, differs = false): string {
  const shown = (Math.floor(identity * 1000 + 1e-9) / 10).toFixed(1)
  // The aligner hands the fraction over rounded to four decimals, so one mismatch in a read of more
  // than 20 000 columns arrives as exactly 1 (issue #202). A read that differs is never "100.0".
  return differs && shown === '100.0' ? '99.9' : shown
}

/**
 * The columns a run of displayed bases [fromBase, toBase) occupies in a row: from the column of its
 * first base to the column of its last. Displayed-base indices survive column filtering, which is
 * why structural segments carry them instead of columns.
 */
export function columnsOfBases(row: string, fromBase: number, toBase: number): [number, number] | null {
  let k = 0, first = -1, last = -1
  for (let col = 0; col < row.length; col++) {
    if (row[col] === '-') continue
    if (k === fromBase) first = col
    if (k === toBase - 1) { last = col; break }
    k++
  }
  return first >= 0 && last >= first ? [first, last] : null
}

/** The x of a ruler tick for the base in column `col`: the CENTRE of its cell, where its letter is. */
export function rulerTickX(col: number, chPx: number): number {
  return (col + 0.5) * chPx
}

export function qLabel(q: number): string {
  return q >= 30 ? 'High' : q >= 20 ? 'Medium' : 'Low'
}

// THERE IS NO CONSENSUS SEQUENCE IN THIS PANEL (2026-08-18, issue #104). The
// alignment is started FROM a sequence window, so the construct in that window IS the
// reference and every read is measured against it — this is reference-guided verification,
// not de-novo assembly of contigs, and a second sequence derived from the reads would be a
// second answer to a question that already has one. The quality-weighted majority vote that
// used to live here moved to dev/align-verify/readMajorityCall.ts, where it is a MEASUREMENT
// rule ("do the reads clearly disagree here") rather than something the app displays.

// The FASTA export lives in exportAlignmentFasta.ts: it pulls in the save route (file-saver), and this
// module must stay importable without a browser (dev/align-verify/reference-disagreement-count.mjs).
