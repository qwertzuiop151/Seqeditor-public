// PURE part of the tooltip shown while a selection is dragged (issue #223): whether it shows, and what it
// says. Kept apart from the component so it is testable without OVE (which the component reads through).
import { selectionExtent } from '../util/rangeGeometry'

type Sel = { start: number; end: number } | undefined
/** A selection as a comparable value; '' for none (a caret or nothing). */
export const selKey = (s: Sel) => (s && s.start >= 0 && s.end >= 0 ? `${s.start}:${s.end}` : '')

/**
 * PURE: what the tooltip says, or null when it shows nothing. It shows only while the pointer drags
 * (`dragging`) AND the drag has changed the selection from what it was at the press (`keyAtPress`):
 * a pan, a scrollbar or a window drag leaves the selection as it was.
 */
export function dragTooltipExtent(dragging: boolean, keyAtPress: string, sel: Sel, seqLen: number): { length: number; bounds: string } | null {
  if (!dragging || !sel) return null
  const key = selKey(sel)
  if (!key || key === keyAtPress) return null
  return selectionExtent(sel.start, sel.end, seqLen)
}
