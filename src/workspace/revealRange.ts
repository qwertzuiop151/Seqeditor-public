// "Land the user on a specific range" — select it AND make the sequence view actually scroll there.
//
// Extracted from Workspace (issue #46) because it is neither window bookkeeping nor file opening:
// it is a self-contained negotiation with OVE's row view, and it is used from more than one place
// (opening a library-search hit, and any future "jump to this feature"). It also carries the two
// hardest-won pieces of knowledge in this area, which should not be buried inside a 1000-line
// component.
import { getSlice } from '../ove/selectors'
import { setMapSelection } from '../map/selection'

/** Distinct forceUpdate values, so clicking the SAME hit twice still re-triggers OVE's scroll. */
let revealTick = 0

/**
 * Make the SEQUENCE map jump to a selection.
 *
 * OVE scrolls the row view in `updateScrollPosition`, which computes the target row as
 * `selectionStart / bpsPerRow`. `getBpsPerRow` falls back to a DEFAULT container width while the
 * pane has not been measured yet (`(dimensions.width || width)`), so a selection written during
 * loading is converted with the wrong row height — it scrolls somewhere wrong or not at all — and
 * worse, it sets `calledUpdateScrollOnce`, which SUPPRESSES the correct scroll that would otherwise
 * happen when the row view mounts (`getReactListRef`). Symptom: the range was selected (visible in
 * the circular view) but the sequence view stayed at base 1.
 *
 * So: wait until the row view is really laid out — non-zero width AND actual rendered rows — then
 * re-assert the same selection with a FRESH `forceUpdate`, which re-enters updateScrollPosition,
 * now with correct dimensions. Bounded; gives up quietly rather than looping.
 */
export function scrollSequenceViewToSelection(editorName: string, start: number, end: number): void {
  // The name goes into a CSS selector, so it must be a plain identifier.
  if (!/^[A-Za-z_][\w-]*$/.test(editorName)) return
  const deadline = Date.now() + 3000
  const waitForLayout = () => {
    const root = document.querySelector(`.veEditor.${editorName}`)
    const rowView = root?.querySelector('.veRowView') as HTMLElement | null
    const hasRows = !!rowView?.querySelector('[data-row-number]')
    if (rowView && rowView.clientWidth > 0 && hasRows) {
      setMapSelection(start, end, editorName, { forceUpdate: `reveal-scroll-${++revealTick}` })
      return
    }
    if (Date.now() < deadline) setTimeout(waitForLayout, 100)
  }
  setTimeout(waitForLayout, 0)
}

/**
 * Reveal a range in an editor: select it and let OVE scroll to it.
 *
 * SELF-VERIFYING instead of timing guesswork: a fixed setTimeout is a bet on when OVE has finished
 * loading, and loading a sequence RESETS selectionLayer — so an early write is simply discarded and
 * the hit silently isn't marked. Here we wait until the editor actually holds sequence data, write
 * the selection through the single writer, then READ IT BACK; we retry only while it hasn't stuck,
 * and stop as soon as it has (so we never fight the user's own later selection).
 */
export function revealRange(editorName: string, sel: { start: number; end: number }): void {
  const MAX_ATTEMPTS = 8
  // Waiting for the sequence to load is bounded too: before this every tick without sequence data was free, so a window closed during
  // the reveal (its slice released) or a slice that never loads re-armed the timer forever (whole-app review, workspace-windows-14).
  // 60 s is only the outer bound for a very large file that is still being read; a closed window stops the loop at once (`loaded`).
  const loadDeadline = Date.now() + 60_000
  let attempts = 0
  let loaded = false
  const tick = () => {
    const slice = getSlice(editorName) as
      | { sequenceData?: { sequence?: string }; selectionLayer?: { start: number; end: number } }
      | undefined
    const len = slice?.sequenceData?.sequence?.length ?? 0
    if (len === 0 && (loaded || Date.now() > loadDeadline)) return // the window went away, or it never loaded
    if (len > 0) {
      loaded = true
      const cur = slice?.selectionLayer
      // Clamp each endpoint into the molecule, but do NOT force start <= end: `start > end` is a
      // legitimate ORIGIN-SPANNING range on a circular construct, and the old
      // `min(sel.start, end)` silently collapsed such a range to a single base.
      const end = Math.max(0, Math.min(sel.end, len - 1))
      const start = Math.max(0, Math.min(sel.start, len - 1))
      if (attempts > 0 && cur && cur.start === start && cur.end === end) {
        scrollSequenceViewToSelection(editorName, start, end)
        return // selection stuck — the scroll is handled by the pass above
      }
      setMapSelection(start, end, editorName, { forceUpdate: `reveal-${++revealTick}` })
      attempts++
    }
    if (attempts < MAX_ATTEMPTS) setTimeout(tick, 150)
  }
  setTimeout(tick, 0)
}
