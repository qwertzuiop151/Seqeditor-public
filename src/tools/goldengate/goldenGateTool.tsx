// Modular cloning as a ToolDef (registered in ../registry.ts), the module that was called "Golden Gate assembly" until 01.12.2026: it assembles the plasmids of a modular cloning kit by their overhangs, and
// the system (GreenGate, GreenBraid, the common syntax of Golden Gate, or one of the user's own) is chosen in the window, so the name of one system did not fit the module. The ids stay as they were
// (`golden-gate`, the kind of its windows, the file `.seqgoldengate`): a pinned module and every saved file keep working. Like the library search it does
// not read the focused document: it works on the plasmids of the chosen folders, so it can be
// launched with nothing open. Its state is the selected parts, held by the window (useAssemblyOfEachSystem): several windows can be open at once (issue #242, a project rule), each saved as a file of its own.
import type { ToolDef, ToolResult } from '../toolTypes'
import GoldenGateView from './GoldenGateView'
import { MODULAR_CLONING_TITLE } from './moduleName'

export const goldenGateTool: ToolDef = {
  id: 'golden-gate',
  label: MODULAR_CLONING_TITLE,
  resultKind: 'golden-gate',
  needs: { target: 'a folder of plasmids', gate: 'none' },
  appliesTo: (docKind) => docKind === 'sequence',
  // the module is still found by the names it was known by and by the systems it holds
  keywords: ['assemble', 'modular cloning', 'golden gate', 'greengate', 'greenbraid', 'moclo', 'modules', 'level 0', 'level 1', 'level 2', 'overhang', 'type IIS', 'build construct', 'clone'],
  needsDoc: false,
  run: async (): Promise<ToolResult | null> => ({ title: MODULAR_CLONING_TITLE, payload: {} }),
  // Forward the function by reference (see librarySearchTool: a narrowing wrapper drops arguments).
  // the payload is `{}` for a window that starts empty and holds the document of the file a window is opened from (goldenGateDocument.ts)
  renderResult: (payload, api) => <GoldenGateView onOpenFile={api.openFile} payload={payload} />,
}
