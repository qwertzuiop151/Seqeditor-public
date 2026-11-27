// WHICH WINDOW an embedded Sequence View lives in, and the editor name that follows from it (whole-app review 22.11.2026).
//
// An embedded view (EmbeddedSequenceView) is an OVE editor of its own and needs an editor name. The tool windows named it after the
// window their data CAME from (`<source>-lmap`, `<source>-pcrseq`, `<source>-enzsel`). Two things went wrong with that:
//
//   * Two tool windows started from one construct (two Linear maps, two PCR windows, Silent mutations beside "Enzymes cutting here")
//     had the SAME name, so one editor state: the window that wrote last showed in both, and closing one emptied the other.
//   * Closing the construct's window releases its editor state and every name that begins with `<id>-` (ove/actions.ts
//     `releaseEditorState`). That emptied the views of tool windows that were still open.
//
// The name now begins with the id of the window the view is MOUNTED in. The Workspace says which window that is, through this context,
// around the content of every window. The prefix rule of `releaseEditorState` then means what it says: the editors of a window go when
// that window goes, and nobody else's.
import { createContext, useContext } from 'react'

/** The id of the workspace window around this subtree (`doc-7`), or null outside any window. */
export const EmbeddedViewHostContext = createContext<string | null>(null)

/**
 * The editor name of a view called `viewName` that is mounted in window `hostWindowId`.
 * A name that already begins with the host's id is kept (the "Enzymes cutting here" dialog sits in the window it reads from), so applying
 * this twice gives the same name. Plain identifier characters only: several helpers put an editor name into a CSS selector.
 */
export function hostedEditorName(viewName: string, hostWindowId: string | null | undefined): string {
  if (!hostWindowId || viewName === hostWindowId || viewName.startsWith(hostWindowId + '-')) return viewName
  return `${hostWindowId}-${viewName}`
}

/** `hostedEditorName` for the window this component is mounted in. A host that addresses its embedded view by name (a selection it
 *  writes into it) resolves the name with this, exactly as the view itself does. */
export function useHostedEditorName(viewName: string): string {
  return hostedEditorName(viewName, useContext(EmbeddedViewHostContext))
}
