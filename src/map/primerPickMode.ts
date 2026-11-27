// "Pick a primer from the map" — a shared interaction any tool can use (see
// docs/agent-context/SeqEditor_Reusable-Modules-and-Routes.md). While active, the caller's window is
// hidden and the user clicks a primer on any of the three views; we resolve its {name, sequence} and
// restore the window.
//
// OVE Sequence Map: we do NOT hit-test the DOM (that was the 45-60px-off bug — the glyphs sit under
// a `.veRowItem` overlay and re-render on mousedown). OVE has a native per-annotation click hook:
// <Editor clickOverrides={{ primerClicked, featureClicked }}> — `withEditorInteractions` calls it with
// the EXACT clicked annotation and skips its own default when we return truthy (same mechanism as the
// `rightClickOverrides` we already use for the delete guards). DocPane/EditorShell route those into
// `pickPrimerFromOveAnnotation()` below. Custom Circular/Linear maps hand us the clicked annotation
// directly via src/map/mapInteraction.ts → tryPickFromAnnotation().
//
// Primers live in TWO buckets: `sequenceData.primers` (OVE primer_bind) AND `sequenceData.features`
// as type PCR_primer (that's where genbankToJson puts a .gb's PCR_primer records — verified). We scan
// both, so a primer resolves regardless of bucket.
//
// Esc cancels; a click that isn't a primer does nothing (stays in pick mode) (2026-07-24).
import { useSyncExternalStore } from 'react'
import { getSeqData, getRootState } from '../ove/selectors'
import { isPrimerAnnotation, toMapAnnotation, type MapAnnotation } from './annotations'
import { revComp } from '../util/dna' // shared IUPAC reverse complement (was a local ACGT-only copy)
import { selectedBases } from '../util/rangeGeometry' // the one origin-aware range→bases helper

export interface PickedPrimer {
  name: string
  sequence: string // 5'->3'
}

type RawRec = Parameters<typeof toMapAnnotation>[0]
type Listener = () => void

let active = false
let finishCurrent: ((p: PickedPrimer | null) => void) | null = null
const listeners = new Set<Listener>()
const notify = () => listeners.forEach((l) => l())


// The primer's 5'->3' sequence from its top-strand coordinates (0-based inclusive; `wraps` = crosses
// the origin). A reverse primer reads as the reverse-complement of the top strand it covers.
function primerSequence(construct: string, a: { start: number; end: number; forward: boolean; wraps: boolean }): string {
  // `wraps` IS `end < start` (map/annotations.ts:118), which is exactly what selectedBases keys on —
  // so the wrap rule stays in one place.
  const sub = selectedBases(construct, a)
  return (a.forward ? sub : revComp(sub)).toUpperCase()
}

// The primer test lives in the shared annotations layer now (both buckets, one rule).
const isPrimerType = (type: string | undefined) => isPrimerAnnotation({ type })

type SeqData = { sequence?: string; primers?: Record<string, RawRec>; features?: Record<string, RawRec> }
type Slice = { sequenceData?: SeqData }

// The EXACT primer for an OVE annotation id. Checks both buckets (primers = primer_bind; features
// filtered to PCR_primer). Overlap-safe by construction: two primers stacked at the same base have
// DIFFERENT ids, and OVE hands us the id of the glyph the user actually clicked.
function findPrimerById(id: string): PickedPrimer | null {
  const editors = (getRootState().VectorEditor ?? {}) as Record<string, Slice>
  for (const name of Object.keys(editors)) {
    const sd = editors[name]?.sequenceData
    if (!sd?.sequence) continue
    const raw = sd.primers?.[id] ?? (sd.features?.[id] && isPrimerType((sd.features[id] as { type?: string }).type) ? sd.features[id] : undefined)
    if (raw) {
      const ann = toMapAnnotation(raw, 'primer')
      return { name: ann.name, sequence: primerSequence(sd.sequence, ann) }
    }
  }
  return null
}

/**
 * OVE's native per-annotation click hook (Sequence Map). Wired as
 * `<Editor clickOverrides={{ primerClicked: …, featureClicked: … }}>`; OVE passes the exact clicked
 * annotation. Returns true when we handled the click, which tells OVE to skip its default (moving the
 * selection/caret) — so a pick never disturbs the document.
 *
 * While picking, a click on a NON-primer feature is swallowed too (returns true, does nothing): the
 * user stays in pick mode instead of silently re-selecting a range (2026-07-24).
 */
export function pickPrimerFromOveAnnotation(
  annotation: { id?: string; type?: string; name?: string; start?: number; end?: number } | undefined,
  editorName: string,
): boolean {
  if (!active || !annotation) return false
  const picked = (annotation.id && findPrimerById(annotation.id)) || fromRawAnnotation(annotation, editorName)
  if (picked) finishCurrent?.(picked)
  return true // swallow the click either way: we are in pick mode, OVE must not re-select
}

// Fallback when the id isn't in either bucket (defensive — OVE renders from the same slice we read).
function fromRawAnnotation(raw: RawRec, editorName: string): PickedPrimer | null {
  if (!isPrimerType((raw as { type?: string }).type)) return null
  const sd = getSeqData(editorName) as { sequence?: string } | undefined
  if (!sd?.sequence) return null
  const ann = toMapAnnotation(raw, 'primer')
  return { name: ann.name, sequence: primerSequence(sd.sequence, ann) }
}

/** The {name, 5'->3' sequence} of an OVE primer annotation, from either bucket, or null when the
 *  annotation is not a primer. Shared by the pick mode and the primer context menu. */
export function primerFromOveAnnotation(
  annotation: { id?: string; type?: string; name?: string; start?: number; end?: number } | undefined,
  editorName: string,
): PickedPrimer | null {
  if (!annotation) return null
  return (annotation.id && findPrimerById(annotation.id)) || fromRawAnnotation(annotation, editorName)
}

/** Subscribe to pick-mode on/off (for hiding the caller window). */
function subscribePickMode(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
function isPickingPrimer(): boolean {
  return active
}

/** React hook: true while a primer pick is in progress. */
export function usePickingPrimer(): boolean {
  return useSyncExternalStore(subscribePickMode, isPickingPrimer, isPickingPrimer)
}

/** Cancel any active pick (Esc / caller abort). */
export function cancelPickPrimer(): void {
  finishCurrent?.(null)
}

/**
 * Custom maps' shared click handler calls this. If a pick is active and the clicked annotation is a
 * primer (kind 'primer', or a feature typed PCR_primer), resolve it and return true so the map skips
 * its normal select-the-range behaviour.
 */
export function tryPickFromAnnotation(ann: MapAnnotation, editorName: string): boolean {
  if (!active) return false
  if (isPrimerAnnotation(ann)) {
    const sd = getSeqData(editorName) as { sequence?: string } | undefined
    if (sd?.sequence) finishCurrent?.({ name: ann.name, sequence: primerSequence(sd.sequence, ann) })
  }
  // Swallow the click either way, as pickPrimerFromOveAnnotation does for the Sequence Map: while picking, a click on a feature is
  // not a selection, and the Circular and Linear maps changed the document's selection on it (whole-app review, map-19).
  return true
}

/** Begin picking a primer from the map. Resolves with the primer, or null if cancelled. */
export function beginPickPrimer(): Promise<PickedPrimer | null> {
  cancelPickPrimer() // never run two at once
  return new Promise<PickedPrimer | null>((resolve) => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        finish(null)
      }
    }
    // No document-level click listener: the map views call in themselves — the Sequence Map through
    // OVE's `clickOverrides` (→ pickPrimerFromOveAnnotation), Circular/Linear through mapInteraction
    // (→ tryPickFromAnnotation). A click anywhere else is simply not a pick.
    const finish = (p: PickedPrimer | null) => {
      document.removeEventListener('keydown', onKey, true)
      active = false
      finishCurrent = null
      notify()
      resolve(p)
    }
    active = true
    finishCurrent = finish
    document.addEventListener('keydown', onKey, true)
    notify()
  })
}

// HMR safety: when this module is hot-swapped, cancel any in-flight pick so its document listeners
// are removed — otherwise stale listeners from previous versions accumulate and double-fire.
if (import.meta.hot) import.meta.hot.dispose(() => cancelPickPrimer())
