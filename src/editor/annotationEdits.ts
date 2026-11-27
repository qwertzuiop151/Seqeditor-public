// The ONE safe path for editing an annotation collection on the live sequence (audit B2).
// OVE keeps features / primers / parts as id-keyed objects on sequenceData; three sites
// (delete an annotation, add a primer, …) each hand-rolled the same read → copy → write-one-
// bucket-back-undoably dance, with their own guards. Divergence here is a data-integrity /
// undo bug (FB-1), so it lives once.
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { getSlice } from '../ove/selectors'
import { UNDOABLE_EDIT } from './undoableEdit'

export type SeqBucket = 'features' | 'primers' | 'parts'
type IdMap = Record<string, unknown>

/**
 * Apply `fn` to one bucket of the editor's sequenceData and write it back as an UNDOABLE
 * edit (FB-1). `fn` receives the current id-keyed map (or {} if the bucket is empty) and
 * returns the next one; return the SAME reference to signal "no change" (no dispatch — the
 * callers' no-op guards, e.g. deleting a missing id, are expressed that way).
 */
export function mutateBucket(editorName: string, bucket: SeqBucket, fn: (current: IdMap) => IdMap): void {
  const sd = getSlice(editorName).sequenceData as Record<string, unknown> | undefined
  if (!sd) return
  const current = (sd[bucket] as IdMap | undefined) ?? {}
  const next = fn(current)
  if (next === current) return
  updateEditor(store, editorName, { sequenceData: { ...sd, [bucket]: next } }, UNDOABLE_EDIT)
}

/** Delete one annotation by id from a bucket (no-op if the id isn't present). */
export function removeAnnotationById(editorName: string, bucket: SeqBucket, id: string | undefined): void {
  if (!id) return
  mutateBucket(editorName, bucket, (current) => {
    if (!(id in current)) return current // no-op → mutateBucket skips the dispatch
    const next = { ...current }
    delete next[id]
    return next
  })
}

/**
 * issue #92: delete annotations that are spread ACROSS buckets in ONE undoable step. Primers live
 * in two buckets (`primer_bind` in `.primers`, `PCR_primer` among the features), so a cleanup that
 * deleted bucket by bucket would leave two undo entries for what the user did once —
 * pressing Ctrl+Z would half-restore the map. One dispatch, one undo.
 */
export function removeAnnotationsFromBuckets(
  editorName: string,
  idsByBucket: Partial<Record<SeqBucket, string[]>>,
): number {
  const sd = getSlice(editorName).sequenceData as Record<string, unknown> | undefined
  if (!sd) return 0
  let removed = 0
  const patch: Record<string, IdMap> = {}
  for (const [bucket, ids] of Object.entries(idsByBucket) as [SeqBucket, string[] | undefined][]) {
    if (!ids?.length) continue
    const current = (sd[bucket] as IdMap | undefined) ?? {}
    const next = { ...current }
    let touched = false
    for (const id of ids) {
      if (id in next) {
        delete next[id]
        removed++
        touched = true
      }
    }
    if (touched) patch[bucket] = next
  }
  if (!removed) return 0
  updateEditor(store, editorName, { sequenceData: { ...sd, ...patch } }, UNDOABLE_EDIT)
  return removed
}

/**
 * issue #26: clear the annotation selection (OVE's `selectedAnnotations`). Deleting an annotation
 * rewrites the bucket but leaves `selectedAnnotations` pointing at the now-gone id, so a second
 * keyboard-Delete re-offered the already-deleted feature. Reset it after a delete. View state,
 * not an undoable edit.
 */
export function clearSelectedAnnotations(editorName: string): void {
  const slice = getSlice(editorName) as { selectedAnnotations?: { idStack?: string[] } }
  if (!slice.selectedAnnotations?.idStack?.length) return
  updateEditor(store, editorName, { selectedAnnotations: { idMap: {}, idStack: [] } })
}
