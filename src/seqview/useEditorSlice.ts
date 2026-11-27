// Reactive read of OVE's editor slice for the seqview readouts/controls.
//
// OVE's redux slice is the single source of truth. Reads go through the dock's ONE
// subscription primitive (ove/useOveSelector → react-redux useSelector); selectSlice returns
// a STABLE reference (the same object while unchanged, or a cached empty slice) so a bare
// slice read re-renders only when that editor's slice changes.
import { selectSlice, type EditorSlice } from '../ove/selectors'
import { useOveSelector } from '../ove/useOveSelector'
import { useEditorName } from '../editor/editorNameContext'

export type { EditorSlice }

// `editorName` defaults to the surrounding window's editor (EditorNameContext), so a
// component just calls useEditorSlice() and gets its own document's slice. An explicit
// arg still overrides (e.g. tests).
export function useEditorSlice(editorNameArg?: string): EditorSlice {
  const ctx = useEditorName()
  const editorName = editorNameArg ?? ctx
  return useOveSelector(selectSlice(editorName))
}
