// issue #50 — "GC profile" as a self-contained ToolDef (registered in ../registry.ts). Captures the
// focused construct; the window itself recomputes as the user changes the sliding-window size.
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import GcProfileView, { type GcPayload } from './GcProfileView'

export const gcTool: ToolDef = {
  id: 'gc-profile',
  label: 'GC profile',
  resultKind: 'gc-profile',
  needs: { target: 'a construct', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['GC content', 'AT rich', 'composition', 'profile', 'plot', 'window'],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning(
        'The construct contains no sequence.',
        'GC profile',
      )
      return null
    }
    const payload: GcPayload = {
      sequence: ctx.sequence,
      circular: ctx.circular,
      docTitle: ctx.docTitle,
      // Kept so a click on the chart can select that window back in the source editor.
      editorName: ctx.editorName,
    }
    return { title: `GC profile: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <GcProfileView payload={payload as GcPayload} api={api} />,
}
