// Custom cloning as a ToolDef (registered in ../registry.ts). It works on sequences the user collected from the maps, not on the
// focused document, so it can be opened with nothing open; and it is one workbench (singleton): its state is the list of parts.
import type { ToolDef, ToolResult } from '../toolTypes'
import CloningView from './CloningView'

export const customCloningTool: ToolDef = {
  id: 'custom-cloning',
  label: 'Custom cloning',
  resultKind: 'custom-cloning',
  needs: { target: 'sequences collected from the maps', gate: 'none' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['gibson', 'type IIS', 'golden gate', 'assembly', 'oligos', 'primers', 'overlap', 'overhang', 'build construct', 'clone', 'design'],
  needsDoc: false,
  singleton: true,
  preferredSize: { width: 1440, height: 900 },
  run: async (): Promise<ToolResult | null> => ({ title: 'Custom cloning', payload: {} }),
  renderResult: (_payload, api) => <CloningView api={api} />,
}
