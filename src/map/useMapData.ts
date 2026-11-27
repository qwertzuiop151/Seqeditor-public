// BL-11 — reactive reads of the OVE editor slice for the custom map.
//
// The map renders inside OVE's <Editor>, which is under the same <Provider
// store> (main.tsx). useSelector therefore re-renders the map whenever the
// sequence or the selection changes. Selecting narrow slices keeps re-renders
// cheap despite OVE's chatty dispatching (references stay stable unless the
// value actually changes).
import { useOveSelector } from '../ove/useOveSelector'
import { useEditorName } from '../editor/editorNameContext'
import type { SelectionLayer } from './selection'
import type { AnnotationVisibility } from './annotations'

interface SequenceData {
  sequence?: string
  circular?: boolean
  features?: unknown
  primers?: unknown
  size?: number
}

// OVE's per-editor annotation-visibility slice (the SAME set OVE's native
// Sequence Map filters on). The custom Circular + Linear maps read this too so
// all three views hide exactly the same annotations — no drift. ONE type: it is
// declared beside the filter that reads it (annotations.ts).
export type { AnnotationVisibility } from './annotations'

interface RootState {
  VectorEditor?: Record<
    string,
    {
      sequenceData?: SequenceData
      selectionLayer?: SelectionLayer
      annotationVisibility?: AnnotationVisibility
    }
  >
}

// editorName defaults to the surrounding window's editor (EditorNameContext).
export function useSequenceData(editorNameArg?: string): SequenceData | undefined {
  const ctx = useEditorName()
  const editorName = editorNameArg ?? ctx
  return useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.sequenceData)
}

export function useAnnotationVisibility(editorNameArg?: string): AnnotationVisibility | undefined {
  const ctx = useEditorName()
  const editorName = editorNameArg ?? ctx
  return useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.annotationVisibility)
}

export function useSelectionLayer(editorNameArg?: string): SelectionLayer | undefined {
  const ctx = useEditorName()
  const editorName = editorNameArg ?? ctx
  return useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.selectionLayer)
}

// Length of the loaded sequence (bp). Prefers explicit size, falls back to the
// sequence string length.
export function seqLenOf(sd: SequenceData | undefined): number {
  if (!sd) return 0
  if (typeof sd.size === 'number' && sd.size > 0) return sd.size
  return sd.sequence?.length ?? 0
}
