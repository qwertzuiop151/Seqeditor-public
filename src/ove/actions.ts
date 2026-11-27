// The OVE "dock" — WRITE channel. Twin of selectors.ts (the READ channel): selectors.ts
// is the ONE place that knows OVE's slice shape for reads; this is the ONE place that
// reaches OVE's action creators for writes. Before this, four modules each re-declared
// their own `actions as unknown as {…}` cast plus the `store.dispatch(creator(payload,
// { editorName }))` plumbing (enzymeFilterController, featureVisibility, findController,
// oveTranslation). Now they import from here.
//
// Two ways to dispatch:
//   • `oveActions` — a TYPED facade for the creators we call by name (autocomplete + arg
//     types at the call site). Callers still choose their own store: `s.dispatch(
//     oveActions.updateSearchText(text, { editorName }))`.
//   • `dispatchOve(name, payload, editorName)` — a GENERIC dispatcher for runtime-built
//     action names (the translation toggles construct names like 'frameTranslationToggleOn').
//     No-ops if OVE has no such creator (defensive — OVE's .d.ts under-declares `actions`,
//     but the runtime object spreads every sub-reducer's creators; verified in index.es.js).
import type { Store } from 'redux'
import { actions } from '@teselagen/ove'
import store from './store'

export type OveMeta = {
  editorName: string
  batchUndoStart?: boolean
  batchUndoEnd?: boolean
  /** Fork patch seqEditorUndoableCutsiteFilter (issue #215): this cut-site filter change is the user's and is one undo step. */
  seqEditorUndoable?: boolean
}
type OveAction = { type: string; payload?: unknown; meta?: unknown }
type Creator = (payload?: unknown, meta?: OveMeta) => OveAction

// The single permissive cast of OVE's runtime `actions` object.
const raw = actions as unknown as Record<string, Creator>

// A FilterEntry is structurally { value, label } — typed here WITHOUT importing the enzyme
// domain type, so the OVE dock stays dependency-free of feature modules.
type CutFilterEntry = { value: string; label: string }

/** Typed facade over the OVE action creators the app dispatches by name. */
export interface OveActions {
  filteredRestrictionEnzymesUpdate(payload: readonly CutFilterEntry[], meta: OveMeta): OveAction
  hideFeatureIndividual(payload: string[], meta: OveMeta): OveAction
  updateSearchText(payload: string, meta: OveMeta): OveAction
  updateMatchNumber(payload: number, meta: OveMeta): OveAction
  toggleFindTool(payload: undefined, meta: OveMeta): OveAction
  toggleHighlightAll(payload: undefined, meta: OveMeta): OveAction
  /** Per-track visibility (features, primers, cutsites, translations, …) by OVE's own key name.
   *  Used to MIRROR one editor's shown tracks into another (the #47 dialog's embedded excerpt must
   *  show exactly what the source window shows, not OVE's defaults). */
  annotationVisibilityShow(payload: string, meta: OveMeta): OveAction
  annotationVisibilityHide(payload: string, meta: OveMeta): OveAction
  /** Circular (true) / linear (false), the reducer behind OVE's own Circular/Linear command. */
  _updateCircular(payload: boolean, meta: OveMeta): OveAction
  /** Replaces the whole sequence data (OVE tidies it up first). */
  updateSequenceData(payload: unknown, meta: OveMeta): OveAction
}

export const oveActions = raw as unknown as OveActions

/**
 * Dispatch an OVE action by (runtime) name with the standard `{ editorName }` meta.
 * Silently no-ops when OVE has no such creator. Store is injectable for tests/callers
 * that pass their own (defaults to the app store).
 */
export function dispatchOve(name: string, payload: unknown, editorName: string, s: Store = store): void {
  const creator = raw[name]
  if (typeof creator !== 'function') return
  s.dispatch(creator(payload, { editorName }))
}

/**
 * Drop a closed window's editor state, and that of the editors MOUNTED IN it (`<name>-…`, e.g. the
 * `-enzsel` preview of a construct window or the embedded Sequence View of a tool window). OVE's
 * VECTOR_EDITOR_CLEAR resets the slice to OVE's empty default, which releases the construct and
 * everything derived from it (issue #151: a closed 364 kb genome kept ~50 MB alive). Only call it
 * after the window has unmounted.
 *
 * The prefix is the HOSTING window, never the window the data came from: an embedded view takes the
 * id of the window it is mounted in as the start of its name (enzymes/embeddedViewHost.ts). While
 * tool windows named their view after their SOURCE window (`<source>-lmap`), closing the construct
 * cleared views that were still on screen in other windows (whole-app review 22.11.2026).
 */
export function releaseEditorState(editorName: string, s: Store = store): void {
  const names = Object.keys((s.getState() as { VectorEditor?: Record<string, unknown> }).VectorEditor ?? {})
  const doomed = names.filter((n) => n === editorName || n.startsWith(editorName + '-'))
  for (const n of doomed) dispatchOve('vectorEditorClear', undefined, n, s)
}
