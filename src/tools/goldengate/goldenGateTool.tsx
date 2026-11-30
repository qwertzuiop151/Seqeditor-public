// Golden Gate assembly as a ToolDef (registered in ../registry.ts). Like the library search it does
// not read the focused document: it works on the plasmids of the chosen folders, so it can be
// launched with nothing open, and it is one workbench (singleton): its state is the selected parts.
import type { ToolDef, ToolResult } from '../toolTypes'
import GoldenGateView from './GoldenGateView'

export const goldenGateTool: ToolDef = {
  id: 'golden-gate',
  label: 'Golden Gate assembly',
  resultKind: 'golden-gate',
  needs: { target: 'a folder of plasmids', gate: 'none' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['assemble', 'greengate', 'moclo', 'modules', 'level 0', 'level 1', 'overhang', 'type IIS', 'build construct', 'clone'],
  needsDoc: false,
  singleton: true,
  run: async (): Promise<ToolResult | null> => ({ title: 'Golden Gate assembly', payload: {} }),
  // Forward the function by reference (see librarySearchTool: a narrowing wrapper drops arguments).
  // the payload is `{}` for a window that starts empty and holds the document of the file a window is opened from (goldenGateDocument.ts)
  renderResult: (payload, api) => <GoldenGateView onOpenFile={api.openFile} payload={payload} />,
}
