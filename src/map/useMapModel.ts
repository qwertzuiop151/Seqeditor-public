// A project rule — the SHARED data layer for the custom maps. Both CircularMap and LinearMap
// previously copy-pasted the identical pipeline (read the OVE slice → normalize annotations
// → apply the SAME visibility filter → stack into rows). Any change to WHICH annotations
// show, or how they stack, had to be edited in two places and could drift. This hook is the
// one source; each map keeps only its own pixel geometry (arcs vs rectangles).
import { useMemo } from 'react'
import { normalizeAnnotations, applyVisibility, type MapAnnotation } from './annotations'
import { assignRows } from './stacking'
import { useSequenceData, useAnnotationVisibility, useSelectionLayer, seqLenOf } from './useMapData'
import { useCutsites, type CutsiteMark } from './useCutsites'
import type { SelectionLayer } from './selection'

export interface MapModel {
  /** Sequence length in bp (0 when nothing is loaded). */
  seqLen: number
  /** OVE's live selection range, or undefined. */
  selection: SelectionLayer | undefined
  /** Visible features + primers, normalized to one MapAnnotation[] lane. */
  annotations: MapAnnotation[]
  /** Row index per annotation (same order as `annotations`) from first-fit stacking. */
  rows: number[]
  /** Deepest stack = number of rows used. */
  rowCount: number
  /** Displayed restriction cut sites (FB-39) — the SAME set OVE shows in the Sequence Map. */
  cutsites: CutsiteMark[]
}

/**
 * The custom maps' shared model: visible, stacked annotations + selection + length, read
 * reactively from the OVE slice. `editorName` defaults to the surrounding window's editor.
 */
export function useMapModel(editorName?: string): MapModel {
  const sequenceData = useSequenceData(editorName)
  const selection = useSelectionLayer(editorName)
  const visibility = useAnnotationVisibility(editorName)
  const seqLen = seqLenOf(sequenceData)

  const annotations = useMemo(
    () => applyVisibility(normalizeAnnotations(sequenceData), visibility),
    [sequenceData, visibility],
  )
  const { rows, rowCount } = useMemo(
    () => assignRows(annotations.map((a) => ({ start: a.start, end: a.end })), seqLen),
    [annotations, seqLen],
  )
  const cutsites = useCutsites(editorName)
  return { seqLen, selection, annotations, rows, rowCount, cutsites }
}
