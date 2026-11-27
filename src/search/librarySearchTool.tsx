// issue #46 — Library search as a ToolDef (registered in ../tools/registry.ts).
// Unlike the digest/codon tools this one does NOT read the focused document: it searches the
// files in the chosen folders. Hence `needsDoc: false` — the Workspace may launch it with no
// sequence window open at all, which is exactly the situation it's for ("which of my plasmids
// had that terminator?" is asked BEFORE anything is open).
import type { ToolDef, ToolResult } from '../tools/toolTypes'
import LibrarySearchView, { type LibrarySearchPayload } from './LibrarySearchView'

export const librarySearchTool: ToolDef = {
  id: 'library-search',
  label: 'Search library',
  resultKind: 'library-search',
  needs: { target: 'a folder of constructs', gate: 'none' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['find', 'search folders', 'where is', 'which plasmid', 'motif', 'feature name', 'across constructs'],
  needsDoc: false,
  // issue #59: pressing "Search library" again raises the window that is already open instead of
  // opening a second one — the search IS its window (query + folders + index), so a duplicate
  // only costs the user their typed query and re-indexes the same folders.
  singleton: true,
  run: async (): Promise<ToolResult | null> => {
    const payload: LibrarySearchPayload = {}
    return { title: 'Search library', payload }
  },
  // Pass the function REFERENCE — do not wrap it in `(file) => api.openExistingFile(file)`.
  // That wrapper silently dropped the second argument (the hit's range + source key), so clicking
  // a result opened the construct but never selected the find, and the "already open" de-dup could
  // never match. TypeScript accepts such a narrowing wrapper without complaint (a function taking
  // fewer parameters is assignable), so it fails silently — hence: forward by reference.
  renderResult: (_payload, api) => <LibrarySearchView onOpenFile={api.openExistingFile} />,
}
