// Hide the auto-added "synthetic DNA construct" source feature (author request
// 2026-07-12).
//
// GenBank/SeqBuilder files carry a full-length `source` feature whose /organism
// (and /label) is "synthetic DNA construct" — auto-generated boilerplate the
// author never wants to see ("that it is synthetic DNA goes without saying"). We
// hide THAT feature specifically, by matching its label — NOT the whole `source`
// type, because other source features (e.g. the "pUC19" backbone-origin source)
// carry valid provenance the author wants to keep.
//
// Hidden via OVE's per-feature `featureIndividualToHide` (keyed by the live
// feature id). This is DISPLAY-ONLY: `sequenceData.features` is untouched, so
// GenBank export still round-trips the source feature losslessly.
// Re-showable any time via OVE's View menu — nothing is deleted.

import store from '../ove/store'
import { getSeqData } from '../ove/selectors'
import { oveActions } from '../ove/actions'
import { EDITOR_NAME } from './constants'

interface LiveFeature {
  id?: string
  name?: string
  type?: string
}

/** A source feature whose label marks it as the auto-added synthetic construct. */
function isSyntheticConstructSource(f: LiveFeature): boolean {
  return (
    (f.type ?? '').toLowerCase() === 'source' &&
    (f.name ?? '').trim().toLowerCase() === 'synthetic dna construct'
  )
}

/**
 * Find the "synthetic DNA construct" source feature(s) in the live editor data
 * and hide them from all three views. Reads OVE's tidied (id-keyed) features, so
 * call AFTER a sequence has been loaded. Idempotent — a no-op when the feature is
 * absent or already hidden.
 */
export function hideSyntheticConstructSource(editorName: string = EDITOR_NAME): void {
  const features = getSeqData(editorName)?.features as Record<string, LiveFeature> | undefined
  if (!features) return
  // OVE keys features by id; use that key (the id the selector matches on),
  // falling back to the feature's own id field.
  const ids = Object.entries(features)
    .filter(([, f]) => isSyntheticConstructSource(f))
    .map(([key, f]) => f.id ?? key)
  if (ids.length === 0) return
  store.dispatch(oveActions.hideFeatureIndividual(ids, { editorName }))
}
