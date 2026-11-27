// Pure layout maths for the resize scroll-anchor (see scrollAnchor.ts for the wiring).
// Keep the reader's PLACE in the sequence when the window is resized (user request 2026-07-23).
//
// The row view wraps the sequence to the available width, so `bpsPerRow` changes with the window.
// The scroll position is stored in PIXELS (row index × row height), which means the same scrollTop
// points at a different base after a resize: maximise a window and the feature you were looking at
// — the search hit you just jumped to — is suddenly somewhere off-screen.
//
// The stable quantity across a re-wrap is the BASE POSITION, not the pixel offset (the user's own
// suggestion). So we continuously remember which base sits in the middle of the viewport and, after
// a resize, scroll back to that base.
//
// Two restore paths, deliberately:
//   • a selection exists  → re-assert it and let OVE do the scrolling itself (exact, and it is what
//     the user is looking at anyway after clicking a search hit)
//   • otherwise           → convert the remembered base back into a row index and set scrollTop
//
// The pure helpers below mirror OVE's own layout maths (`getBpsPerRow`: bundle 121744, with
// `marginWidth: defaultMarginWidth$1 = 50`, bundle 135339/115187). Using the SAME formula on both
// sides makes the round-trip self-consistent even if a constant ever drifts.
/** OVE's row margin (bundle: `defaultMarginWidth$1 = 50`, passed as the row view's marginWidth). */
export const ROW_MARGIN_WIDTH = 50

/** Bases per rendered row for a given container width — OVE's formula. At least 1, never NaN. */
export function bpsPerRowFor(containerWidth: number, charWidth: number, marginWidth = ROW_MARGIN_WIDTH): number {
  if (!Number.isFinite(containerWidth) || !Number.isFinite(charWidth) || charWidth <= 0) return 1
  return Math.max(1, Math.floor((containerWidth - marginWidth) / charWidth))
}

/** Row index a base falls into. */
export function rowForBp(bp: number, bpsPerRow: number): number {
  if (bpsPerRow <= 0) return 0
  return Math.max(0, Math.floor(bp / bpsPerRow))
}

/** First base of a row. */
export function bpForRow(row: number, bpsPerRow: number): number {
  return Math.max(0, row * bpsPerRow)
}

/**
 * Which base is vertically centred right now, from the rendered rows.
 * Returns null when nothing is rendered yet (nothing to anchor to).
 */
export function centerBpFromDom(rowView: HTMLElement, bpsPerRow: number): number | null {
  const rows = rowView.querySelectorAll('[data-row-number]')
  if (!rows.length) return null
  const box = rowView.getBoundingClientRect()
  const centerY = box.top + box.height / 2
  let best: { row: number; dist: number } | null = null
  for (const el of rows) {
    const r = (el as HTMLElement).getBoundingClientRect()
    // Prefer the row containing the centre; otherwise keep the nearest as a fallback.
    const dist = centerY < r.top ? r.top - centerY : centerY > r.bottom ? centerY - r.bottom : 0
    const rowNo = Number((el as HTMLElement).getAttribute('data-row-number'))
    if (!Number.isFinite(rowNo)) continue
    if (!best || dist < best.dist) best = { row: rowNo, dist }
    if (dist === 0) break
  }
  return best ? bpForRow(best.row, bpsPerRow) : null
}

/** Height of one rendered row, for converting a row index back into a scroll offset. */
export function measuredRowHeight(rowView: HTMLElement): number {
  const row = rowView.querySelector('[data-row-number]') as HTMLElement | null
  const h = row?.getBoundingClientRect().height ?? 0
  return h > 0 ? h : 0
}
