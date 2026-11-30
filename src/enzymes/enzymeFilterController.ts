// Runtime bridge between our persistence layer and OVE's redux-held cut-site
// filter (BL-06). This is the ONLY enzyme module that imports the OVE bundle;
// all testable logic lives in the pure modules it delegates to.
//
// OVE keeps the displayed cut-site set in `state.VectorEditor[editor]
// .restrictionEnzymes.filteredRestrictionEnzymes` (session-only). We:
//   1. restore the persisted set (or a sensible Golden-Gate-friendly default)
//      once at startup, and
//   2. subscribe to the store to persist the set whenever it changes,
// so the selection survives a reload. Writes go through OVE's own meta action
// (`actions.filteredRestrictionEnzymesUpdate`) — the exact path OVE's built-in
// "Filter Cut Sites" component uses — so there is no OVE-bundle patch.

import { updateEditor } from '@teselagen/ove'
import type { Store } from 'redux'
import store from '../ove/store'
import { getSlice } from '../ove/selectors'
import { oveActions } from '../ove/actions'
import { EDITOR_NAME } from '../editor/constants'
import type { FilterEntry } from './enzymeTypes'
import { DEFAULT_FILTER, SPECIAL_FILTERS, type SpecialFilterKey } from './specialFilters'
import { getStoredFilter, setStoredFilter } from './enzymeStorage'
import { loadConstructSelection, saveConstructSelection } from './enzymeSelectionStore'
import { enzymeFilterValue } from './enzymeDisplayName'

// OVE quirk: an EMPTY filteredRestrictionEnzymes array means "no filter → show
// ALL cut sites" (index.es.js filteredCutsitesSelector: length===0 ⇒ returns the
// full cutsitesByName). So "Clear all" (= show NOTHING) cannot be an empty list.
// We instead apply a single sentinel entry that matches no real enzyme: it keeps
// filteredEnzymes non-empty (skipping the show-all branch) but resolves to zero
// cut sites. It is stripped from every read so it never appears in the UI.
export const NONE_VALUE = '__none_selected__'
const NONE_ENTRY: FilterEntry = { value: NONE_VALUE, label: '(none)' }

// Multi-window (BL-01): every function targets a specific editor. `editorName`
// defaults to EDITOR_NAME so single-window callers and tests are unaffected; the
// shared top bar's Enzyme panel passes the FOCUSED document's editor name so the
// cut-site filter acts on the active window (SeqBuilder-style). The persisted set
// (localStorage) stays app-wide — a newly opened window is seeded from it via
// seedFilterForEditor().

/** Read the currently displayed cut-site filter set (sentinel stripped). */
export function readFilter(s: Store = store, editorName: string = EDITOR_NAME): FilterEntry[] {
  const raw = getSlice(editorName, s).restrictionEnzymes?.filteredRestrictionEnzymes ?? []
  return raw.filter((e) => e.value !== NONE_VALUE)
}

/**
 * Apply a filter set to OVE and persist it. If the (real) set is empty we write
 * the sentinel so OVE shows NO cut sites instead of ALL of them; any stray
 * sentinel from a prior clear is stripped first so it never accumulates.
 */
export function applyFilter(
  entries: FilterEntry[],
  s: Store = store,
  editorName: string = EDITOR_NAME,
  undoable = true,
): void {
  const real = entries.filter((e) => e.value !== NONE_VALUE)
  const toApply = real.length === 0 ? [NONE_ENTRY] : real
  // Issue #215: a change the user makes here is one undo step (fork patch seqEditorUndoableCutsiteFilter); before, Ctrl+Z skipped it
  // and took back the sequence edit made before it. Only the start-up restore below passes `undoable = false`.
  s.dispatch(oveActions.filteredRestrictionEnzymesUpdate(toApply, { editorName, seqEditorUndoable: undoable }))
  setStoredFilter(toApply)
}

/**
 * Apply a filter set to ONE editor WITHOUT persisting it (embedded views).
 *
 * `applyFilter` above also writes localStorage, which is right for the user's own window but wrong
 * for a throwaway PREVIEW editor: the "Enzymes cutting here…" dialog drives its embedded Sequence
 * View from the enzymes currently ticked in the dialog, and persisting those would silently replace
 * the app-wide cut-site selection the moment the user glanced at a candidate enzyme.
 */
export function applyFilterEphemeral(
  entries: FilterEntry[],
  s: Store = store,
  editorName: string = EDITOR_NAME,
): void {
  const real = entries.filter((e) => e.value !== NONE_VALUE)
  const toApply = real.length === 0 ? [NONE_ENTRY] : real
  s.dispatch(oveActions.filteredRestrictionEnzymesUpdate(toApply, { editorName }))
}

/** Reset to the app default and persist. That default is EMPTY — no cut sites shown until the
 *  user ticks enzymes (specialFilters.ts DEFAULT_FILTER; single-cutters + Type IIS was proposed
 *  and rejected 2026-07-14). Applied via the NONE sentinel, so it means "show nothing", not
 *  OVE's "empty ⇒ show all". */
export function resetFilter(s: Store = store, editorName: string = EDITOR_NAME): void {
  applyFilter(DEFAULT_FILTER.map((e) => ({ ...e })), s, editorName)
}

/** Toggle a special group (single/double/triple/type2s) on/off. */
export function toggleSpecialGroup(
  key: SpecialFilterKey,
  s: Store = store,
  editorName: string = EDITOR_NAME,
): FilterEntry[] {
  const opt = SPECIAL_FILTERS[key]
  const current = readFilter(s, editorName)
  const has = current.some((e) => e.value === opt.value)
  const next = has
    ? current.filter((e) => e.value !== opt.value)
    : [...current, { ...opt }]
  applyFilter(next, s, editorName)
  return next
}

/**
 * Add one or more named enzymes to the displayed set (idempotent), UNDER THE NAME THAT WAS TICKED.
 *
 * REVISED 2026-07-29 (issue #82). Between v1.22.0 and here this function substituted the lab kit's
 * spelling, so ticking `BbsI` displayed `BpiI` — the v1.22.0 reading of issue #69, since OVE labels a
 * cut site with the name of the enzyme that was ticked and this is the only place that name can be
 * chosen. The correction: once a user has settled on a name, work goes on with that enzyme, and
 * a feature annotated "BbsI recognition site" must not sit under a cut labelled BpiI. So the
 * ticked name goes in unchanged, and the kit's name reaches the user as an ANNOTATION instead — the
 * enzyme list's `<EnzymeKitHint>`, `enzymeNameWithKitNumber` in the digest windows, and the tube
 * number in OVE's own cut-site dialog (`enzymeNoteBridge`).
 *
 * Anything comparing against this set must go through `enzymeFilterValue`, which is the same
 * expression by construction — see #82, where the write side and the read side had drifted apart.
 */
export function addEnzymesToFilter(
  names: string[],
  s: Store = store,
  editorName: string = EDITOR_NAME,
): FilterEntry[] {
  const current = readFilter(s, editorName)
  const present = new Set(current.map((e) => e.value.toLowerCase()))
  const additions: FilterEntry[] = []
  for (const raw of names) {
    const name = raw.trim()
    const value = enzymeFilterValue(raw)
    if (!present.has(value)) {
      additions.push({ value, label: name })
      present.add(value)
    }
  }
  if (additions.length === 0) return current
  const next = [...current, ...additions]
  applyFilter(next, s, editorName)
  return next
}

/** Remove a filter entry by its value. */
export function removeFilterEntry(
  value: string,
  s: Store = store,
  editorName: string = EDITOR_NAME,
): FilterEntry[] {
  const next = readFilter(s, editorName).filter((e) => e.value !== value)
  applyFilter(next, s, editorName)
  return next
}

// FB-6d: OVE's getAdditionalEnzymesSelector is memoised on the "customEnzymes"
// localStorage STRING but is not re-invoked mid-session by an empty updateEditor,
// so a freshly-added custom enzyme's cut sites never appeared until a full reload.
// DocPane passes the custom-enzyme set as OVE's `additionalEnzymes` PROP; bumping
// that prop reference forces the selector to recompute immediately. This event is
// the signal to re-read localStorage and re-pass the prop.
export { ENZYMES_CHANGED_EVENT } from './enzymeEvents'
import { ENZYMES_CHANGED_EVENT } from './enzymeEvents'

/**
 * After writing to the "customEnzymes"/"enzymeGroups" localStorage stores, nudge
 * OVE to recompute the enzyme universe (and thus cut sites) WITHOUT a page reload:
 * an updateEditor tick plus an app event that makes DocPane re-pass the
 * `additionalEnzymes` prop (FB-6d).
 */
export function refreshEnzymeUniverse(s: Store = store, editorName: string = EDITOR_NAME): void {
  updateEditor(s, editorName, {})
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ENZYMES_CHANGED_EVENT))
}

/**
 * Seed a freshly opened window's editor (FB-32 + issue #68).
 *
 * A NEW window must not inherit an already-open window's enzymes, so with no `constructKey` — or
 * none remembered for it — this applies the NONE sentinel (= show nothing) and touches no stored
 * set. But re-opening the SAME construct restores ITS selection, which is the half FB-32 left for
 * later and issue #68 asked for. Both rules hold at once because the memory is keyed by construct,
 * not by window.
 */
export function seedFilterForEditor(editorName: string, s: Store = store, constructKey?: string, enzymes?: readonly string[]): void {
  const remembered = constructKey ? loadConstructSelection(constructKey) : null
  // `enzymes`: a document a module made (the product of a cloning plan) opens with the enzymes that module used ticked, so that its cut sites are shown at once (30.11.2026). They win over a
  // remembered selection (a name seen before is no reason for the product of another plan to open without them) and are no user change: they are recorded below like any other seed.
  const named = [...new Set((enzymes ?? []).map((n) => n.trim()).filter(Boolean))]
  const entries: FilterEntry[] = named.length ? named.map((name) => ({ value: enzymeFilterValue(name), label: name })) : remembered && remembered.length ? remembered : [{ ...NONE_ENTRY }]
  // The editor is put on the watch list only AFTER the seed is in the store and recorded. The watcher runs synchronously inside the
  // dispatch; registered before it, the editor had no recorded state yet, so the seed itself was taken for a user change and stored:
  // an empty entry for every construct that was merely opened, each taking one of the 300 remembered slots and pushing real selections
  // out (whole-app review 22.11.2026).
  constructByEditor.delete(editorName)
  s.dispatch(oveActions.filteredRestrictionEnzymesUpdate(entries, { editorName }))
  // Record what we just applied, so the watcher's first diff is against reality and seeding
  // itself is never mistaken for a user change.
  lastByEditor.set(editorName, JSON.stringify(readFilter(s, editorName)))
  registerEditorConstruct(editorName, constructKey)
}

// --- per-construct memory (issue #68) --------------------------------------
//
// Which construct each open editor holds. The watcher below needs it to know WHERE to save a
// change; without it a selection made in a document window went nowhere at all, because the
// original persistence subscription read only the DEFAULT editor ('main') while every real
// document window is 'doc-N'. That is why the enzymes were not being saved.
const constructByEditor = new Map<string, string>()
const lastByEditor = new Map<string, string>()

/** Tell the controller which construct an editor is showing (empty key = forget it). */
export function registerEditorConstruct(editorName: string, constructKey?: string): void {
  if (constructKey) constructByEditor.set(editorName, constructKey)
  else constructByEditor.delete(editorName)
}

/**
 * The file an editor's construct lives in has changed: Save As, or the first save of a new sequence (whole-app review 22.11.2026).
 *
 * The key used to be set once, when the construct was loaded. After Save As the watcher kept storing under the OLD file, so the new file
 * reopened without enzymes and the old one with ticks made after it had been left; a new sequence had no key and was never stored at all.
 * From here on the editor is remembered under `constructKey`, and what it shows now is stored there, so the new file opens the way the
 * window looks. The old file's entry is left as it was. Called by the Workspace after every save that succeeded; the same key is a no-op.
 */
export function rekeyEditorConstruct(editorName: string, constructKey: string | undefined, s: Store = store): void {
  if ((constructKey || '') === (constructByEditor.get(editorName) || '')) return
  registerEditorConstruct(editorName, constructKey)
  if (!constructKey) return
  const current = readFilter(s, editorName)
  lastByEditor.set(editorName, JSON.stringify(current))
  // Nothing ticked and nothing remembered under the new file: no entry, an empty one would only take a slot. Nothing ticked over a file
  // that has an entry (this window was saved over it): the entry is of another construct and is replaced.
  if (current.length || loadConstructSelection(constructKey)) saveConstructSelection(constructKey, current)
}

/** Drop an editor from the watch list when its window closes. */
export function unregisterEditor(editorName: string): void {
  constructByEditor.delete(editorName)
  lastByEditor.delete(editorName)
}

let unwatchConstructs: (() => void) | undefined

/**
 * Watch every registered editor and remember its enzyme selection against its construct.
 * Idempotent; call once at startup.
 */
export function initConstructEnzymeMemory(s: Store = store): void {
  unwatchConstructs?.()
  unwatchConstructs = s.subscribe(() => {
    for (const [editorName, key] of constructByEditor) {
      const current = JSON.stringify(readFilter(s, editorName))
      if (current === lastByEditor.get(editorName)) continue
      lastByEditor.set(editorName, current)
      saveConstructSelection(key, JSON.parse(current) as FilterEntry[])
    }
  })
}

/** Tear down the per-construct watcher. */
export function stopConstructEnzymeMemory(): void {
  unwatchConstructs?.()
  unwatchConstructs = undefined
}

let unsubscribe: (() => void) | undefined

/**
 * Restore the persisted cut-site filter at startup, then keep localStorage in
 * sync with any change the user makes (via our panel OR OVE's native filter).
 * Idempotent — safe to call once from main.tsx after the editor slice exists.
 */
export function initEnzymeFilterPersistence(s: Store = store): void {
  const stored = getStoredFilter()
  applyFilter(stored ?? DEFAULT_FILTER.map((e) => ({ ...e })), s, EDITOR_NAME, false)

  let last = JSON.stringify(readFilter(s))
  unsubscribe?.()
  unsubscribe = s.subscribe(() => {
    const current = JSON.stringify(readFilter(s))
    if (current !== last) {
      last = current
      const parsed = JSON.parse(current) as FilterEntry[]
      setStoredFilter(parsed)
    }
  })
}

/** Tear down the persistence subscription. */
export function stopEnzymeFilterPersistence(): void {
  unsubscribe?.()
  unsubscribe = undefined
}

// HMR: `initEnzymeFilterPersistence` is idempotent WITHIN one module instance (it unsubscribes
// first), but a hot reload REPLACES the module — the new instance gets a fresh `unsubscribe`
// binding and can no longer reach the old subscription, which then lives on and keeps writing to
// localStorage. Disposing here runs on the OLD instance, which still holds its own handle.
//
// This project has been bitten by exactly this before (document listeners accumulating across hot
// reloads until events fired several times); `import.meta.hot.dispose` is the established fix.
// Dev-only — `import.meta.hot` is undefined in a production build and the block is stripped.
if (import.meta.hot) {
  import.meta.hot.dispose(() => stopEnzymeFilterPersistence())
}
