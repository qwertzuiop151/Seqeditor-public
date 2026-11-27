// Keep the reader's PLACE in the sequence across a minimize/maximize (user request 2026-07-23).
//
// The row view wraps the sequence to the available width, so a minimize→restore or
// maximize→restore changes `bpsPerRow`. The scroll position is stored in PIXELS (row index × row
// height), so the same scrollTop points at a DIFFERENT base after the re-wrap: maximise a window
// and the feature you were looking at — the search hit you just jumped to — is off-screen.
//
// The stable quantity across a re-wrap is the BASE POSITION, not the pixel offset (the user's own
// suggestion). Design choice (user, 2026-07-23): restore on the minimize/maximize TOGGLES only —
// NOT continuously on every free resize, which felt busy. So sampling is invisible (a scroll
// listener that just remembers the centred base) and the actual scroll only happens when the
// owner calls `restore()` after a toggle.
//
// The pure layout maths live in scrollAnchorModel.ts and mirror OVE's own `getBpsPerRow`
// (bundle 121744, marginWidth = defaultMarginWidth$1 = 50).
import { getSlice } from '../ove/selectors'
import { setMapSelection } from '../map/selection'
import { effectiveCharWidth } from './fontSize'
import { bpsPerRowFor, rowForBp, centerBpFromDom, measuredRowHeight } from './scrollAnchorModel'

const charWidthOf = (editorName: string): number => {
  const w = (getSlice(editorName) as { charWidth?: number } | undefined)?.charWidth
  return Number.isFinite(w) && (w as number) > 0 ? (w as number) : effectiveCharWidth()
}

/**
 * The scrollTop that brings `targetRow` to the middle of the row view, judged from the rows rendered now; null when none is rendered.
 *
 * OVE's row view is a virtualised list of VARIABLE row heights (a row grows with the features, primers and cut-site labels it carries), so
 * row r does not start at r times one row's height (whole-app review packet 3, seqview-and-editor-11/12: with every fifth row taller the
 * view landed 125 rows past the remembered one). When the row is rendered its own position is exact; otherwise the nearest rendered row
 * and the mean height of the rendered rows give an estimate, which the next pass corrects once the list has rendered around it.
 */
export function scrollTopTowardsRow(rowView: HTMLElement, targetRow: number): { scrollTop: number; exact: boolean } | null {
  const box = rowView.getBoundingClientRect()
  let ref: { row: number; top: number } | null = null
  let total = 0
  let n = 0
  for (const el of rowView.querySelectorAll('[data-row-number]')) {
    const row = Number((el as HTMLElement).getAttribute('data-row-number'))
    if (!Number.isFinite(row)) continue
    const r = (el as HTMLElement).getBoundingClientRect()
    if (row === targetRow) return { scrollTop: Math.max(0, rowView.scrollTop + r.top - box.top - (box.height - r.height) / 2), exact: true }
    total += r.height
    n++
    if (!ref || Math.abs(row - targetRow) < Math.abs(ref.row - targetRow)) ref = { row, top: r.top }
  }
  if (!ref || total <= 0) return null
  const mean = total / n
  const top = rowView.scrollTop + ref.top - box.top + (targetRow - ref.row) * mean
  return { scrollTop: Math.max(0, top - (box.height - mean) / 2), exact: false }
}

/** Further passes a restore may take while it is still estimating (the list renders the new place asynchronously). */
const MAX_EXTRA_PASSES = 5

export interface ReadingAnchor {
  /** Jump back to the remembered base after a re-wrap. Call on the minimize/maximize toggle. */
  restore: () => void
  dispose: () => void
}

/**
 * Track the centred base of `editorName`'s row view (invisibly, via scroll) so it can be restored
 * on demand. Nothing scrolls until `restore()` is called — that is the whole point of the "toggle
 * only" behaviour. Safe to install before the row view exists; it is resolved lazily.
 */
export function installReadingAnchor(editorName: string, root: HTMLElement): ReadingAnchor {
  let anchorBp: number | null = null
  let rafId = 0
  let suppressUntil = 0 // ignore the scroll events our own restore() provokes

  const rowViewEl = (): HTMLElement | null => root.querySelector('.veRowView')

  const sample = () => {
    if (Date.now() < suppressUntil) return
    const rowView = rowViewEl()
    if (!rowView || rowView.clientWidth <= 0) return
    const bp = centerBpFromDom(rowView, bpsPerRowFor(rowView.clientWidth, charWidthOf(editorName)))
    if (bp !== null) anchorBp = bp
  }

  const onScroll = () => {
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      sample()
    })
  }

  let extraPasses = 0
  const doRestore = () => {
    const rowView = rowViewEl()
    if (!rowView || rowView.clientWidth <= 0) return
    // Preferred: if there is a selection (e.g. the search hit just opened), re-assert it and let
    // OVE scroll to it exactly. noFocus: a window toggle must not steal keyboard focus.
    const sel = (getSlice(editorName) as { selectionLayer?: { start: number; end: number } } | undefined)?.selectionLayer
    if (sel && sel.start > -1 && sel.end > -1) {
      setMapSelection(sel.start, sel.end, editorName, { forceUpdate: `resize-${Date.now()}`, noFocus: true })
      return
    }
    if (anchorBp === null) return
    const row = rowForBp(anchorBp, bpsPerRowFor(rowView.clientWidth, charWidthOf(editorName)))
    const to = scrollTopTowardsRow(rowView, row)
    if (to) {
      suppressUntil = Math.max(suppressUntil, Date.now() + 300)
      rowView.scrollTop = to.scrollTop
      if (!to.exact && extraPasses < MAX_EXTRA_PASSES) {
        extraPasses++
        setTimeout(doRestore, 120)
      }
      return
    }
    const rowHeight = measuredRowHeight(rowView)
    if (!rowHeight) return
    rowView.scrollTop = row * rowHeight
  }

  // scroll does not bubble, but it does CAPTURE — one listener on the root covers the row view
  // even when OVE remounts it.
  root.addEventListener('scroll', onScroll, true)
  sample() // seed from the current position

  return {
    restore: () => {
      // The row view re-wraps ASYNC after a minimize/maximize; restore across a few frames, and
      // pause sampling meanwhile so the transient scroll doesn't overwrite the base we're aiming at.
      suppressUntil = Date.now() + 600
      extraPasses = 0
      requestAnimationFrame(doRestore)
      setTimeout(doRestore, 140)
      setTimeout(doRestore, 360)
    },
    dispose: () => {
      root.removeEventListener('scroll', onScroll, true)
      if (rafId) cancelAnimationFrame(rafId)
    },
  }
}
