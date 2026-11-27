// issue #36 — write matched oligos onto the construct as primers, in ONE undoable step.
// Mirrors createPrimerFromSelection (type PCR_primer per issue #35, strand-coloured), but batches
// all hits at once so a single Ctrl+Z removes the whole annotation run.
//
// THE DUPLICATE GUARD READS BOTH BUCKETS (issue #111), and the reason is the same one that made
// "Remove incomplete" look broken in #92: a primer lives in one of TWO places. `primer_bind` parses
// into `.primers`, while `PCR_primer` — the type THIS function writes, and the one SeqBuilder and
// SnapGene use — comes back in `.features` after a save and reopen. The guard used to look in
// `.primers` alone, so it was blind to every primer already on a construct loaded from disk and
// annotated the whole table again on top of what was already drawn.
import { mutateBucket } from '../editor/annotationEdits'
import { APPEARANCE_PALETTE } from '../editor/appearance'
// issue #93: the SHARED primer id source. This module used to hold a primer id counter of its own
// next to the one in editor/primerActions — two counters, same prefix, one bucket, so a hand-made
// primer overwrote an annotated one and the id then pointed at the wrong annotation.
import { newPrimerId } from '../editor/annotationIds'
import { getSeqData } from '../ove/selectors'
import { EDITOR_NAME } from '../editor/constants'
import { collectAnnotations } from './incompletePrimers'
import { classifyHits, describeOtherNames } from './annotatePrimersDedupe'
import type { OligoHit } from './oligoMatch'

/**
 * Add the given hits as primers. Returns how many were actually added (after de-dup).
 * `chosenByName`: the hits were picked with the name filter, so a site that carries another name
 * does not hold them back (issue #197; the rule and its numbers are at `classifyHits`).
 */
export function annotatePrimersFromHits(
  hits: OligoHit[],
  editorName: string = EDITOR_NAME,
  opts: { chosenByName?: boolean } = {},
): number {
  if (!hits.length) return 0
  let added = 0
  // Read once: an id must also avoid the FEATURES bucket, where PCR_primer-typed primers live and
  // which renders into the same row view.
  const seqData = getSeqData(editorName)
  const features = seqData?.features as Record<string, unknown> | undefined

  // What the map ALREADY shows, out of BOTH buckets. `ExportableSequence` carries an index signature
  // rather than declared buckets, so the shape is named here rather than widened there.
  const { fresh, alreadyThere, underOtherName } = classifyHits(
    hits,
    collectAnnotations(seqData as Parameters<typeof collectAnnotations>[0]),
    opts,
  )
  if (!fresh.length) {
    // "Already on the map" was said for BOTH reasons, which is how a site drawn under another
    // oligo's number read as "your primer is there" when the name the user was looking for was
    // nowhere on the construct (reported 07.09.2026). Name the two cases apart.
    window.toastr?.info(
      underOtherName.length
        ? `Nothing added. ${describeOtherNames(underOtherName)}`
        : 'All matched primers are already annotated.',
      'Primers',
    )
    return 0
  }

  mutateBucket(editorName, 'primers', (current) => {
    const next = { ...current }
    for (const h of fresh) {
      const id = newPrimerId(next, features)
      next[id] = {
        id,
        // One annotation per oligo, also where two oligos share a site (09.10.2026): each
        // number is a primer of its own on the map, in the Properties list and in the saved file.
        name: h.name,
        type: 'PCR_primer',
        start: h.start,
        end: h.end,
        strand: h.strand,
        forward: h.forward,
        annotationTypePlural: 'primers',
        color: h.forward ? APPEARANCE_PALETTE.primerForward : APPEARANCE_PALETTE.primerReverse,
      }
      added++
    }
    return added ? next : current // return same ref if nothing new → no dispatch/undo entry
  })
  // Every path says what it did, including the one that changed nothing (the #101 rule). "5 added,
  // 7 already on the map" is the answer to the question this guard exists for; a bare "5 added"
  // leaves the user wondering where the other seven went.
  window.toastr?.success(
    `${added} primer${added === 1 ? '' : 's'} annotated.` +
      (alreadyThere.length > 0 ? ` ${alreadyThere.length} already annotated.` : '') +
      (underOtherName.length > 0 ? ` ${describeOtherNames(underOtherName)}` : ''),
    'Primers',
  )
  return added
}
