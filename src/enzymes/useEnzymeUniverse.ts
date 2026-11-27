// The enzyme set every embedded OVE <Editor> is fed — one definition, one subscription.
//
// This is the half of issue #119 that stops the bug from coming back. OVE builds a window's cut
// sites from {...its own 267 defaults, ...additionalEnzymes, ...groups}, so whatever a call site
// passes as `additionalEnzymes` decides which enzymes that view can draw at all. DocPane passed the
// whole universe; SelectionSequenceView (the "Enzymes cutting here…" preview) passed
// `getCustomEnzymes()` — the user's hand-built enzymes only. The dialog therefore LISTED LguI,
// computed on our 353, and the embedded map beside it drew nothing, because LguI is one of the 86
// FastDigest enzymes absent from OVE's defaults. Reported as "some appear live while others don't".
//
// It was the same mistake DocPane had already made and had already been fixed for (FB-6d), repeated
// at a second call site a year later. Two hand-kept expressions of one idea is the shape of that
// bug, so there is now one expression and a test that scans every <Editor> for it
// (`enzymeData.test.ts`).
import { useEffect, useState } from 'react'
import { getAllEnzymeDefs, getAllEnzymesByName } from './enzymeData'
import { getCustomEnzymes } from './enzymeStorage'
import { ENZYMES_CHANGED_EVENT } from './enzymeEvents'
import type { Enzyme, EnzymesByName } from './enzymeTypes'

/** Re-read `read()` whenever the custom-enzyme store changes; a new value per change. */
function useOnEnzymesChanged<T>(read: () => T): T {
  const [value, setValue] = useState<T>(read)
  useEffect(() => {
    const onChanged = () => setValue(read())
    window.addEventListener(ENZYMES_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(ENZYMES_CHANGED_EVENT, onChanged)
  }, [read]) // `read` is a module-level function at every call site, so this subscribes once
  return value
}

/**
 * The same universe as a definition LIST — the shape `getCutsitesFromSequence` takes — for the
 * custom maps' cut sites (`map/useCutsites`). It used to call `getCustomEnzymes()` inside a memo
 * keyed on sequence and filter only, so an enzyme the user had just created appeared in the
 * Sequence Map (fed through `useEnzymeUniverse`) but not in Circular/Linear until the sequence or
 * the filter happened to change — the two render paths disagreeing.
 */
export function useEnzymeDefs(): Enzyme[] {
  return useOnEnzymesChanged(readEnzymeDefs)
}
const readEnzymeDefs = (): Enzyme[] => getAllEnzymeDefs(getCustomEnzymes())

/**
 * The whole universe — OVE's defaults plus the lab kit plus the user's own — in the shape OVE's
 * `additionalEnzymes` prop takes, refreshed when the custom-enzyme store changes.
 *
 * A NEW OBJECT per change on purpose: OVE's `getAdditionalEnzymesSelector` memoizes on the prop's
 * identity, so re-passing a mutated same object would leave the cut sites stale.
 */
export function useEnzymeUniverse(): EnzymesByName {
  return useOnEnzymesChanged(readEnzymeUniverse)
}
const readEnzymeUniverse = (): EnzymesByName => getAllEnzymesByName(getCustomEnzymes())
