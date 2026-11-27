// BL-11 — THE single writer for OVE's selection.
//
// WRITE: selecting a base range merges `selectionLayer` (and clears `caretPosition`, which is
// EXCLUSIVE with a selection) into the editor slice via the proven `updateEditor` lever — the
// same imperative path panels.ts uses for panelsShown. OVE's Sequence Map then highlights the
// range natively and scrolls to it.
//
// INVARIANT: a programmatic selection ALWAYS also focuses the editor's DOM node.
// OVE binds typing element-scoped (`new Combokeys(this.node)`), so a store-only selection looks
// marked but cannot be typed over — the bug the user hit with Ctrl+A. Keeping the two together in
// this one function means every caller (select-all, map feature click, search-hit reveal, future
// ones) gets consistent behaviour instead of each re-discovering the trap.
//
// READ paths live in the reactive hooks (useMapData); this module is the imperative writer plus
// the pure selectionLayer shape.
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { EDITOR_NAME } from '../editor/constants'
import { focusEditorDom } from '../editor/editorFocus'

export interface SelectionLayer {
  start: number
  end: number
}

export interface SetSelectionOptions {
  /** Changing value → OVE re-scrolls to the selection even if `start` is unchanged (re-clicking
   *  the same search hit). OVE ignores the literal value "end", so never pass that. */
  forceUpdate?: string | number
  /** Skip the focus step. Only for callers that must not steal focus from a text input. */
  noFocus?: boolean
}

/** Select an inclusive base range (0-based). Passing start<0 clears the selection. */
export function setMapSelection(start: number, end: number, editorName: string = EDITOR_NAME, opts: SetSelectionOptions = {}): void {
  if (start < 0 || end < 0) {
    updateEditor(store, editorName, { selectionLayer: { start: -1, end: -1 } })
    return
  }
  updateEditor(store, editorName, {
    caretPosition: -1,
    selectionLayer: opts.forceUpdate === undefined ? { start, end } : { start, end, forceUpdate: opts.forceUpdate },
  })
  // Inseparable from the selection — see the invariant note above.
  if (!opts.noFocus) focusEditorDom(editorName)
}
