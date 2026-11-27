// The OVE dock's EVENT channel — the ONE hook for reading OVE's store reactively.
//
// Before this the app had TWO subscription families (useSyncExternalStore in
// seqview/useEditorSlice vs react-redux useSelector in map/useMapData) plus three
// hand-rolled `store.subscribe → setState` loops (ViewMenu, EnzymePanel, Workspace). This
// unifies them on react-redux `useSelector`: the whole app is under <Provider store> (main
// .tsx), and useSelector is `useSyncExternalStoreWithSelector` internally, so it is tearing-
// safe and does the selector-equality bail-out correctly (pass `isEqual` for derived
// object/array results so a component re-renders only when its slice of interest changes).
import { useSelector } from 'react-redux'
import type { RootState } from './selectors'

export function useOveSelector<T>(select: (root: RootState) => T, isEqual?: (a: T, b: T) => boolean): T {
  return useSelector(select, isEqual)
}

// NO SHALLOW COMPARATOR IS OFFERED HERE ANY MORE (2026-11-19). It was re-exported for "callers
// selecting a flat object (e.g. the annotationVisibility map)", and that one caller was wrong with
// it: OVE changes the old annotationVisibility object in place before it hands out a new one, so
// old and new compared equal and the track list never redrew (editor/viewTracks.ts). Select a
// PRIMITIVE (a string, a number, a boolean) built from the state, or the whole slice, whose
// reference does change.
