// Typed access to OVE's Redux store — the ONE place that encapsulates the
// RootState / VectorEditor slice shape. Before this, `store.getState() as
// { VectorEditor?: Record<string, ...> }` was re-declared ad-hoc at ~12 call
// sites, each re-inventing the slice form. Now the coupling to OVE's slice shape
// lives here; call sites use getSlice / getSeqData / getRootState.
import type { Store } from 'redux'
import store from './store'
import type { ExportableSequence } from '../io/exportSequence'
import type { FilterEntry } from '../enzymes/enzymeTypes'
import type { FrameState } from '../seqview/translationFrames'
import { hasSelectionRange } from './selectionShape'

// One editor instance's slice — the UNION of fields the app reads. All optional
// (OVE populates lazily). `sequenceData` is the loose ExportableSequence (index
// signature); call sites that need richer shapes (features/primers as records)
// refine the result locally.
export interface EditorSlice {
  sequenceData?: ExportableSequence
  // OVE caret: 0-based gap index, exclusive with selectionLayer (a range sets
  // caretPosition:-1; a click sets selectionLayer:-1..-1). -1 = no caret.
  selectionLayer?: { start: number; end: number }
  caretPosition?: number
  // OVE's selected-annotation set (features/primers/parts clicked in a view). Shape:
  // { idMap: { id: annotation }, idStack: [id,…] }. Used by FB-17 (guard keyboard delete).
  selectedAnnotations?: { idMap?: Record<string, unknown>; idStack?: string[] }
  frameTranslations?: FrameState
  annotationVisibility?: Record<string, boolean>
  charWidth?: number
  restrictionEnzymes?: { filteredRestrictionEnzymes?: FilterEntry[] }
  // OVE's find-tool state (FB-29). Our custom find popup drives search purely through
  // these slice fields — OVE's row-view search-highlight selector reads them
  // (isOpen + searchText gate the match layers; matchNumber picks the active/scrolled
  // match; highlightAll shows all vs only the current match).
  findTool?: {
    isOpen?: boolean
    searchText?: string
    matchNumber?: number
    highlightAll?: boolean
  }
  // OVE's per-editor undo history (redux reducer `sequenceDataHistory`). Undo is
  // available when `past` is non-empty, redo when `future` is. FB-21 reads this to
  // drive the GLOBAL undo/redo buttons; VE_UNDO/VE_REDO actions mutate it.
  sequenceDataHistory?: { past?: unknown[]; future?: unknown[] }
}

export interface RootState {
  form?: unknown
  tg_modalState?: unknown
  VectorEditor?: Record<string, EditorSlice>
}

// Stable empty slice so external-store hooks (useSyncExternalStore) receive a
// CACHED reference when an editor has no slice yet — returning a fresh {} each
// call would make useSyncExternalStore loop.
const EMPTY_SLICE: EditorSlice = {}

export function getRootState(s: Store = store): RootState {
  return s.getState() as RootState
}

/** Every editor OVE currently holds a slice for — open document windows AND derived preview
 *  editors (`<src>-enzsel`). Needed by settings that are app-wide rather than per window: the
 *  sequence letter size is one value, so writing it has to reach every editor (issue #134). */
export function getEditorNames(s: Store = store): string[] {
  return Object.keys(getRootState(s).VectorEditor ?? {})
}

/** This editor's slice, or a stable empty slice if it doesn't exist yet. */
export function getSlice(editorName: string, s: Store = store): EditorSlice {
  return getRootState(s).VectorEditor?.[editorName] ?? EMPTY_SLICE
}

/** A root-state selector for this editor's slice (for useOveSelector / useEditorSlice).
 *  Returns the stable EMPTY_SLICE when absent so useSyncExternalStore-based hooks don't loop. */
export function selectSlice(editorName: string): (root: RootState) => EditorSlice {
  return (root) => root.VectorEditor?.[editorName] ?? EMPTY_SLICE
}

/** This editor's live sequenceData (OVE's single source of truth), or undefined. */
export function getSeqData(editorName: string, s: Store = store): ExportableSequence | undefined {
  return getSlice(editorName, s).sequenceData
}

/** True when this editor has an OVE-native undo step available (FB-21). */
export function canUndo(editorName: string, s: Store = store): boolean {
  return (getSlice(editorName, s).sequenceDataHistory?.past?.length ?? 0) > 0
}

/** True when this editor has an OVE-native redo step available (FB-21). */
export function canRedo(editorName: string, s: Store = store): boolean {
  return (getSlice(editorName, s).sequenceDataHistory?.future?.length ?? 0) > 0
}

/**
 * The RANGE selected in an editor, or null. A bare caret is not a selection: OVE keeps
 * `caretPosition` and `selectionLayer` exclusive, and a layer with a negative
 * bound is how it expresses "no range". Shared so the tool context and the module gating cannot
 * disagree about what counts as a selection.
 */
export function getSelectionRange(editorName: string, s: Store = store): { start: number; end: number } | null {
  const sl = getSlice(editorName, s).selectionLayer
  return hasSelectionRange(sl) ? { start: sl!.start, end: sl!.end } : null
}

/**
 * The same question as a PREDICATE over a raw slice, so a caller that must SUBSCRIBE to the answer
 * asks it in the same words as one that reads it once (issue #128).
 *
 * The top bar used to call `getSelectionRange` during render, on the assumption that it re-rendered
 * on every store change. It does not: Workspace subscribes to the history signature alone, which a
 * selection does not touch — so every module gated on a range stayed greyed out for the life of the
 * window, however long the selection was held. A boolean is the right shape for a subscription:
 * `useOveSelector` bails out on primitive equality, so the bar re-renders when the ANSWER changes
 * rather than on every drag frame.
 */
export function sliceHasSelectionRange(slice: EditorSlice | undefined): boolean {
  return hasSelectionRange(slice?.selectionLayer)
}
