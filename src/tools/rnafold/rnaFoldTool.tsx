// "RNA folding" as a self-contained ToolDef (registered in ../registry.ts): the secondary structure of ONE region of the construct, as the RNAfold web server shows it. The window opens on the selection of the construct
// it was started on (the menus of a range start it with the range selected first), or on the whole construct where nothing is selected.
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import RnaFoldView, { type RnaFoldPayload } from './RnaFoldView'
import { openingRegion } from './rnaFoldRegion'

export const rnaFoldTool: ToolDef = {
  id: 'rna-folding',
  label: 'RNA folding',
  resultKind: 'rna-folding',
  needs: { target: 'a selected region', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: [
    'RNA structure', 'secondary structure', 'folding', 'RNAfold', 'ViennaRNA', 'minimum free energy', 'partition function', 'base-pair probability', 'dot plot', 'mountain plot', 'centroid',
    'hairpin', 'stem-loop', 'terminator', 'UTR', 'ribozyme', 'tRNA', 'ensemble',
  ],
  preferredSize: { width: 1480, height: 960 },
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning('The construct contains no sequence.', 'RNA folding')
      return null
    }
    const payload: RnaFoldPayload = {
      sequence: ctx.sequence,
      circular: ctx.circular,
      docTitle: ctx.docTitle,
      editorName: ctx.editorName,
      region: ctx.selection ? openingRegion(ctx.selection, ctx.sequence.length) : null,
    }
    return { title: `RNA folding: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <RnaFoldView payload={payload as RnaFoldPayload} api={api} />,
}
