// Multi-window (BL-01): which OVE editor a component subtree belongs to.
//
// Every per-document component (EditorShell, seqview controls, custom maps, tooltip)
// reads its editor name from this context instead of the hardcoded EDITOR_NAME, so N
// documents can each drive their own OVE editor instance in the shared store. The
// workspace wraps each window's subtree in <EditorNameContext.Provider value={docId}>.
// Default = the single-editor constant, so single-window callers (and tests) are
// unaffected when no provider is present.
import { createContext, useContext } from 'react'
import { EDITOR_NAME } from './constants'

export const EditorNameContext = createContext<string>(EDITOR_NAME)

export function useEditorName(): string {
  return useContext(EditorNameContext)
}
