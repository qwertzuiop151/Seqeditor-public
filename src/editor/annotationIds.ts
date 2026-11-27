// issue #93 — ONE source of primer ids for the whole app, plus a guard against an id that the
// document already carries.
//
// THE BUG THIS EXISTS TO KILL: `primerActions.ts` and `io/annotatePrimers.ts` each held their own
// `makeIdFactory('primer')`. Two module-level counters, same prefix, both starting at 1, both
// writing into the SAME id-keyed `sequenceData.primers` — so the first primer created by hand in a
// document that had been annotated from an oligo table was written as `primer-1` ON TOP of the
// oligo's `primer-1`. `mutateBucket` spreads by key, so that silently DELETED the annotated primer,
// and the id then resolved to the wrong annotation: `openAnnotationEditor` double-clicked the node
// carrying `data-id="primer-1"` and OVE opened the dialog of a completely different reverse primer
// (2026-08-03, pDC131).
//
// A counter alone is not enough, because uniqueness has to hold against the DOCUMENT, not against
// this session's call history: ids also arrive from a parsed file, from undo/redo, and from the
// features bucket (our primers are typed PCR_primer, and `primer_bind` vs `PCR_primer` land in
// different buckets while BOTH render into the same row view — a duplicate across buckets would
// make `[data-id=…]` ambiguous again). So the caller passes the maps the id must avoid.
import { makeIdFactory } from '../util/id'

const nextPrimerId = makeIdFactory('primer')

/**
 * A primer id no annotation in `taken` uses. Pass every id-keyed bucket the new primer will be
 * rendered beside (primers AND features) — an id is only unique if it is unique where it is read.
 */
export function newPrimerId(...taken: (Record<string, unknown> | undefined | null)[]): string {
  let id = nextPrimerId()
  // Bounded by construction: the counter is monotonic, so at most as many turns as there are
  // existing ids. Kept as a plain loop rather than a max-of-suffixes so it also steps over ids
  // that do not look like ours at all.
  while (taken.some((map) => map && id in map)) id = nextPrimerId()
  return id
}
