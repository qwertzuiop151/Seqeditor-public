// Edit-menu actions (BL-10 ref 5) — our own implementations of the OVE Edit
// commands we surface in the Quickbar's Edit dropdown, driven the robust way
// (read the redux slice, write through updateEditor). Notably, Reverse Complement
// Selection uses our feature-preserving reverseComplementRange (BL-24 fix) instead
// of OVE's built-in, which silently DROPS features crossing the region boundary.
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { getSlice } from '../ove/selectors'
import { EDITOR_NAME } from './constants'
import { UNDOABLE_EDIT } from './undoableEdit'
import { reverseComplementRange, type RcSequenceData } from '../io/revcompSelection'
import { setMapSelection } from '../map/selection'
import { hideSyntheticConstructSource } from './featureVisibility'

// OVE stores features/primers LIVE as id-keyed objects ({ id: {...} }), but the
// pure reverseComplementRange module works on ARRAYS (its unit tests use arrays).
// We normalize object→array before the transform and array→object after, so the
// tested module stays untouched and OVE gets back its native id-keyed shape.
type IdMap<T> = Record<string, T>
type Coll<T> = T[] | IdMap<T> | undefined

interface OveSequenceData {
  sequence?: string
  features?: Coll<{ id?: string }>
  primers?: Coll<{ id?: string }>
  [k: string]: unknown
}

interface EditorSlice {
  sequenceData?: OveSequenceData
  selectionLayer?: { start: number; end: number }
}

// Reads via the shared selector; refines sequenceData to the richer OveSequenceData
// (features/primers as id-keyed collections) this module needs.
function slice(editorName: string): EditorSlice {
  const s = getSlice(editorName)
  return { sequenceData: s.sequenceData as OveSequenceData | undefined, selectionLayer: s.selectionLayer }
}

function toArray<T>(coll: Coll<T>): T[] {
  if (Array.isArray(coll)) return coll
  if (coll && typeof coll === 'object') return Object.values(coll)
  return []
}

function toIdMap<T extends { id?: string }>(arr: T[]): IdMap<T> {
  const out: IdMap<T> = {}
  arr.forEach((item, i) => {
    out[item.id ?? String(i)] = item
  })
  return out
}

/**
 * Reverse-complement the selected range, PRESERVING boundary-crossing features
 * (BL-24). No-op with a toast when nothing is open / selected.
 */
export function reverseComplementSelectionEdit(editorName: string = EDITOR_NAME): void {
  const { sequenceData, selectionLayer: sel } = slice(editorName)
  if (!sequenceData?.sequence) {
    window.toastr?.warning('No construct open.', 'Reverse complement')
    return
  }
  if (!sel || sel.start < 0 || sel.end < 0) {
    window.toastr?.warning('Select a region first.', 'Reverse complement')
    return
  }
  // object→array for the pure module, then array→object back for OVE.
  const asArrays = {
    ...sequenceData,
    features: toArray(sequenceData.features),
    primers: toArray(sequenceData.primers),
  } as unknown as RcSequenceData
  const result = reverseComplementRange(asArrays, sel.start, sel.end) as unknown as OveSequenceData
  const oveReady = {
    ...result,
    features: toIdMap(toArray(result.features)),
    primers: toIdMap(toArray(result.primers)),
  }
  updateEditor(store, editorName, { sequenceData: oveReady }, UNDOABLE_EDIT) // FB-1: undoable
  // A source cut by the flip (the range crosses its end) comes back as pieces with new ids; the
  // "synthetic DNA construct" source is hidden by id, so the hiding is applied to the pieces too.
  hideSyntheticConstructSource(editorName)
  window.toastr?.success('Selection reverse-complemented.', 'Reverse complement')
}

/** Select the whole sequence. Routed through the single selection writer so the editor also gets
 *  DOM focus — otherwise the selection can't be typed over (see map/selection.ts, a project rule). */
export function selectAll(editorName: string = EDITOR_NAME): void {
  const { sequenceData } = slice(editorName)
  const len = sequenceData?.sequence?.length ?? 0
  if (len <= 0) return
  setMapSelection(0, len - 1, editorName)
}
