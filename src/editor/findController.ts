// FB-29 — drive OVE's sequence search from our own find popup, purely through the
// editor's Redux slice (no OVE toolbar / find-bar involved). OVE's row-view highlight
// selector (`searchLayersSelector`) reads three slice fields to render + scroll to
// matches: `findTool.isOpen` and `findTool.searchText` gate whether any match layers
// exist, `findTool.matchNumber` picks the active (scrolled-to, emphasised) match, and
// `findTool.highlightAll` decides all-matches vs current-only. We write them via OVE's
// own meta actions (same dispatch path as enzymeFilterController / featureVisibility),
// so the coupling to OVE's slice shape stays inside OVE's blessed action creators.
//
// The magnifier was NOT OVE-native chrome we were stuck with — it was our own
// `focusedToolList = ['findTool']` in toolbar.ts. FB-29 empties that list (thinner
// window chrome) and replaces OVE's find bar with this controller + <FindPopup>.
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { getSlice, getSeqData } from '../ove/selectors'
import { oveActions } from '../ove/actions'
import { computeMatches, type FindOptions, type SeqDataLite, type UnifiedMatch } from './findMatch'
import { setMapSelection } from '../map/selection'
import { focusEditorDom } from './editorFocus'

// Re-export the pure find API so <FindPopup> imports everything from the controller.
export { computeMatches, normalizeQuery, firstMatchFrom, matchIndexAfterEdit, type UnifiedMatch, type FindStrand } from './findMatch'

export interface FindState {
  isOpen: boolean
  searchText: string
  matchNumber: number
}

/** Build the unified match list for this editor's live sequenceData (FB-37). */
export function findMatches(editorName: string, rawText: string, opts: FindOptions = {}): UnifiedMatch[] {
  return computeMatches(getSeqData(editorName) as SeqDataLite | undefined, rawText, opts)
}

/** Where a search starts from (issue #164): the selection's start, else the caret, else -1. */
export function searchOrigin(editorName: string): number {
  const sl = getSlice(editorName) as { selectionLayer?: { start: number }; caretPosition?: number }
  if (sl.selectionLayer && sl.selectionLayer.start >= 0) return sl.selectionLayer.start
  return typeof sl.caretPosition === 'number' ? sl.caretPosition : -1
}

/** Open search on this editor: findTool.isOpen = true and highlightAll = true. */
export function openFind(editorName: string): void {
  const ft = getSlice(editorName).findTool
  if (!ft?.isOpen) store.dispatch(oveActions.toggleFindTool(undefined, { editorName }))
  if (!ft?.highlightAll) store.dispatch(oveActions.toggleHighlightAll(undefined, { editorName }))
}

/**
 * Show these matches' SEQUENCE hits as OVE's search highlight (2026-09-27). OVE's own search
 * (`findTool.searchText`) always searches both strands and literally, so it stays EMPTY; OVE then
 * draws exactly the layers handed to it here (`searchLayersSelector` returns the temporary layers
 * alone when there is no search text). `matchNumber` still picks the emphasised one.
 */
export function showMatches(editorName: string, matches: UnifiedMatch[], opts?: { keepPosition?: boolean }): void {
  // Only clear OVE's own searchText when it is non-empty: dispatching updateSearchText('') unconditionally resets matchNumber to 0,
  // which makes RowView jump to the first match at the top of the map whenever the document changes while Find is open (issue #253).
  if (getSlice(editorName).findTool?.searchText) {
    store.dispatch(oveActions.updateSearchText('', { editorName }))
  }
  if (opts?.keepPosition) {
    store.dispatch(oveActions.updateMatchNumber(-1, { editorName }))
  }
  const searchLayers = matches
    .filter((m) => m.kind === 'sequence')
    .map((m) => ({
      start: m.start,
      end: m.end,
      forward: !m.bottomStrand,
      isSearchLayer: true,
      className: 'veSearchLayer' + (m.bottomStrand ? ' veSearchLayerBottomStrand' : ''),
    }))
  updateEditor(store, editorName, { temporaryAnnotations: { searchLayers } })
}

/**
 * Navigate to a unified match by SELECTING it — a real selection (2026-09-27: not a pseudo-selection
 * that has to be clicked first), written through the one selection path
 * (`setMapSelection`, a project rule) so every tool treats it like any other selection (#22). The
 * find field keeps the keyboard while it is open (`noFocus`), so Enter keeps stepping; closing the
 * bar hands the focus to the editor (`closeFind`), and from then on typing replaces the selection.
 * A sequence hit also becomes OVE's emphasised search layer.
 */
let navCounter = 0
export function goToUnifiedMatch(editorName: string, m: UnifiedMatch): void {
  if (m.kind === 'sequence' && m.layerIndex != null) {
    store.dispatch(oveActions.updateMatchNumber(m.layerIndex, { editorName }))
  }
  // forceUpdate: OVE re-scrolls even when the same range is selected again.
  setMapSelection(m.start, m.end, editorName, { noFocus: true, forceUpdate: ++navCounter })
}

/**
 * Hand an editor shortcut typed in the find field to the editor (issue #158: the found range "is not a
 * real selection"). The field keeps the keyboard while the bar is open, so Ctrl+K and the other OVE
 * commands, which ignore keys typed into an input, never reached the selection. The editor takes the
 * focus and the same key combination is replayed on it; the bar stays open. Text keys of the field
 * itself (Ctrl+A/C/V/X/Z/Y) are not handed over.
 */
const FIELD_KEYS = new Set(['a', 'c', 'v', 'x', 'z', 'y', 'f'])
export function isEditorShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && e.key.length === 1 && !FIELD_KEYS.has(e.key.toLowerCase())
}
export function handShortcutToEditor(editorName: string, e: KeyboardEvent): void {
  focusEditorDom(editorName)
  const target = document.activeElement
  if (!target || target.tagName === 'INPUT') return
  const replay = new KeyboardEvent('keydown', {
    key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true,
  })
  // the hotkey libraries OVE uses read the legacy key codes, which a constructed event does not carry
  Object.defineProperty(replay, 'keyCode', { get: () => e.keyCode })
  Object.defineProperty(replay, 'which', { get: () => e.which || e.keyCode })
  target.dispatchEvent(replay)
}

/** Close search: clear the highlights, mark the tool closed, and give the editor the keyboard so
 *  the selection a search left behind can be typed over. */
export function closeFind(editorName: string, opts: { focusEditor?: boolean } = {}): void {
  store.dispatch(oveActions.updateSearchText('', { editorName }))
  updateEditor(store, editorName, { temporaryAnnotations: { searchLayers: [] } })
  if (opts.focusEditor) focusEditorDom(editorName)
  if (getSlice(editorName).findTool?.isOpen) {
    store.dispatch(oveActions.toggleFindTool(undefined, { editorName }))
  }
}
