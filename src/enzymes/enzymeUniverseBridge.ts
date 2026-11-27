// ONE enzyme universe, including inside the OVE bundle (issue #119).
//
// THE STRUCTURE THIS FIXES, measured 2026-08-27. The OVE bundle does not import
// @teselagen/sequence-utils — it INLINES it. So at runtime there are two copies of the same enzyme
// data (both sequence-utils 0.3.42: 3732 aliased, 267 "default"), and the app takes a different
// SUBSET from each: OVE's hard-coded 267 names, versus our 267 + the lab's FastDigest kit = 353.
// The content never diverges; the subset does.
//
// Where OVE merges the `additionalEnzymes` prop the two agree, because the union IS our 353
// (`restrictionEnzymesSelector` spreads {...defaults, ...additionalEnzymes, ...groups}). That is why
// the Sequence Map in a document window has always been right. But three places inside the bundle
// read the default table WITHOUT that merge, and there the missing 86 show:
//   · the name printed for a ticked enzyme that cuts 0 times — LguI rendered as the raw filter
//     value "lgui", since the lookup that supplies its proper spelling misses;
//   · the "an enzyme of that name already exists" check when the user builds a custom enzyme;
//   · the membership list behind the "Type IIS Enzymes" group.
// And the fourth was the reported one: a call site that simply did not pass the prop at all.
//
// TWO HALVES, and they are deliberately different in kind:
//   1. every <Editor> is fed from one definition — `useEnzymeUniverse`, guarded by a test that
//      scans for the prop, so a new editor cannot forget it (that was the actual bug);
//   2. this bridge, which fills OVE's own table, so the paths that never take the prop are covered
//      too and the 267/353 split stops existing at all.
//
// The patch only EXPOSES the object. Everything decided here is in TypeScript, where it can be
// tested; the bundle keeps no knowledge of our modules (a patch importing from src/ would be a
// maintenance trap), and with the global absent OVE behaves exactly as it always did.
import { getAllEnzymesByName } from './enzymeData'
import { getCustomEnzymes } from './enzymeStorage'
import { ENZYMES_CHANGED_EVENT } from './enzymeEvents'
import type { Enzyme } from './enzymeTypes'

declare global {
  interface Window {
    /** OVE's own `defaultEnzymesByName`, exposed by the patch so this module can fill it. */
    __seqEditorOveDefaultEnzymes?: Record<string, Enzyme>
  }
}

/**
 * OVE's table as the bundle shipped it, captured before we touch it.
 *
 * Kept because the sync REPLACES rather than accumulates: deleting a custom enzyme has to restore
 * whatever stood under that name, and a key we once injected has to disappear again. Without a
 * baseline the table could only ever grow, so a custom "EcoRI" would outlive its own deletion.
 */
let shipped: Record<string, Enzyme> | null = null

/**
 * Make OVE's table hold exactly `what OVE shipped` ∪ `our universe`, IN PLACE.
 *
 * In place, and that is the point: OVE's `restrictionEnzymesSelector` takes the object through
 * `createSelector(() => defaultEnzymesByName, …)`, i.e. it compares by identity and would never
 * recompute for a fresh object anyway. Reactivity stays where it already is — on the
 * `additionalEnzymes` prop, which DocPane re-passes on the enzymes-changed event. This bridge is
 * COVERAGE, not reactivity; confusing the two would leave a menu that never refreshes.
 *
 * @returns false when the bundle is unpatched (nothing to fill) — not an error, just plain OVE.
 */
export function syncOveEnzymeUniverse(): boolean {
  if (typeof window === 'undefined') return false
  const target = window.__seqEditorOveDefaultEnzymes
  if (!target) return false
  if (!shipped) shipped = { ...target }
  const next: Record<string, Enzyme> = { ...shipped, ...getAllEnzymesByName(getCustomEnzymes()) }
  for (const key of Object.keys(target)) if (!(key in next)) delete target[key]
  Object.assign(target, next)
  return true
}

/** Fill OVE's table now and again whenever the custom-enzyme store changes. */
export function installEnzymeUniverseBridge(): void {
  if (typeof window === 'undefined') return
  syncOveEnzymeUniverse()
  window.addEventListener(ENZYMES_CHANGED_EVENT, syncOveEnzymeUniverse)
}

/** Test seam: forget the captured baseline so a fresh bundle stub can be measured. */
export function resetEnzymeUniverseBridgeForTests(): void {
  shipped = null
}
