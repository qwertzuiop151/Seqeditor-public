// issue #217 — "Local structure" as a self-contained ToolDef (registered in ../registry.ts). Captures the focused construct; the
// window itself refolds as the user changes the window size or the molecule, and follows edits of the construct.
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import StructureProfileView, { type StructurePayload } from './StructureProfileView'

export const structureTool: ToolDef = {
  id: 'local-structure',
  label: 'Local structure',
  resultKind: 'local-structure',
  needs: { target: 'a construct', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['secondary structure', 'folding', 'free energy', 'MFE', 'hairpin', 'stem-loop', 'RNA structure', 'structuredness', 'profile'],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning('The construct contains no sequence.', 'Local structure')
      return null
    }
    const payload: StructurePayload = { sequence: ctx.sequence, circular: ctx.circular, docTitle: ctx.docTitle, editorName: ctx.editorName }
    return { title: `Local structure: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <StructureProfileView payload={payload as StructurePayload} api={api} />,
}
