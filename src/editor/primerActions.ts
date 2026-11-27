// BL-22 — create a Forward / Reverse primer directly from a selected range.
// Surfaced at the TOP of OVE's selection right-click menu (via rightClickOverrides
// in EditorShell). We build the primer object in OVE's native id-keyed shape (strand
// ±1, forward, colour from the appearance scheme) and merge it into sequenceData.primers
// through updateEditor.
//
// issue #35: the type is PCR_primer, NOT primer_bind. `primer_bind` is a primer BINDING SITE;
// an oligo the user designs is a PCR_primer — that is the category SeqBuilder uses (see
// pDC126f.sbd: 35 PCR_primer) and what a domain user expects. On export,
// preservePrimerTypesForExport (src/io/exportSequence.ts) keeps PCR_primer verbatim by
// routing it through the features bucket, and genbankToJson re-buckets PCR_primer back
// into primers on reopen — so it round-trips as PCR_primer, not primer_bind.
import { getSeqData } from '../ove/selectors'
import { EDITOR_NAME } from './constants'
import { mutateBucket } from './annotationEdits'
import { APPEARANCE_PALETTE } from './appearance'
// issue #93: ONE id source for every primer writer (this module and io/annotatePrimers used to
// hold a counter each, both starting at 1, both writing into the same bucket).
import { newPrimerId } from './annotationIds'
import { rangeLength } from '../util/rangeGeometry'

export function createPrimerFromSelection(
  start: number,
  end: number,
  forward: boolean,
  editorName: string = EDITOR_NAME,
): { id: string; name: string } | null {
  const sd = getSeqData(editorName)
  if (!sd || start == null || end == null || start < 0 || end < 0) {
    window.toastr?.warning('Select a region first.', 'Create primer')
    return null
  }
  // Avoid BOTH buckets: our primers are typed PCR_primer, and a `.features` entry renders into the
  // same row view — a shared id would make the `[data-id=…]` lookup in openAnnotationEditor
  // ambiguous even without overwriting anything.
  const id = newPrimerId(
    sd.primers as Record<string, unknown> | undefined,
    sd.features as Record<string, unknown> | undefined,
  )
  const name = forward ? 'Forward Primer' : 'Reverse Primer'
  const primer = {
    id,
    name,
    type: 'PCR_primer',
    start,
    end,
    strand: forward ? 1 : -1,
    forward,
    annotationTypePlural: 'primers',
    color: forward ? APPEARANCE_PALETTE.primerForward : APPEARANCE_PALETTE.primerReverse,
  }
  // FB-1 undoable; mutateBucket owns the read→spread→write-back path.
  mutateBucket(editorName, 'primers', (current) => ({ ...current, [id]: primer }))
  // A selection across the origin (start > end) is valid; its length needs the sequence length.
  const len = rangeLength(start, end, (sd.sequence ?? '').length)
  window.toastr?.success(
    `${forward ? 'Forward' : 'Reverse'} primer created (${len} nt).`,
    'Create primer',
  )
  // issue #34: the caller pops a rename prompt with this default name preselected.
  return { id, name }
}

// issue #34: rename a primer in place (undoable). No-op if the id is gone or the name is
// unchanged/blank — a cancelled rename must not touch the freshly created primer.
export function renamePrimer(id: string, name: string, editorName: string = EDITOR_NAME): void {
  const trimmed = name.trim()
  if (!id || !trimmed) return
  mutateBucket(editorName, 'primers', (current) => {
    const existing = current[id] as { name?: string } | undefined
    if (!existing || existing.name === trimmed) return current // no-op → no dispatch
    return { ...current, [id]: { ...existing, name: trimmed } }
  })
}
