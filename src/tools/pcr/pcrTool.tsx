// "PCR" as a self-contained ToolDef (registered in ../registry.ts; the Workspace never imports this directly): the one module for what
// "PCR specificity check" and "Find PCR primers" were two modules for (2026-11-19). run() captures the focused sequence and what the
// launching gesture handed over (a primer, a region); the analysis happens live inside the result window (PcrWorkbenchView).
//
// The resultKind stays 'pcr': the Custom cloning window opens a PCR of its plan under that kind (ToolResultApi.openToolResult), and the
// window is hidden under it while a primer is picked from a map (useDocWindows hiddenWhilePicking).
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import PcrWorkbenchView, { type PcrPayload } from './PcrWorkbenchView'
import { validRegion } from './pcrWorkbench'
import { getSlice } from '../../ove/selectors'

export const pcrTool: ToolDef = {
  id: 'pcr',
  label: 'PCR',
  resultKind: 'pcr',
  needs: { target: 'a construct with primers, or a selected region and oligo tables', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  // What the two modules were found by, together, and their names for whoever looks for the module by the name it had.
  keywords: [
    'mispriming',
    'off-target',
    'amplicon',
    'product size',
    'specificity',
    'Tm',
    'annealing temperature',
    'primers',
    'amplify',
    'flanking',
    'oligo table',
    'forward',
    'reverse',
    'pcr',
    'region',
    'primer pair',
    'pcr specificity check',
    'find pcr primers',
    'design primers',
    'new primers',
    'primer design',
    'number oligos',
    'oligo list',
    'excel',
    'order primers',
    'melting temperature',
    'primer list',
  ],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning('The construct contains no sequence.', 'PCR')
      return null
    }
    const seed = ctx.seed as { name?: unknown; sequence?: unknown; region?: { start?: unknown; end?: unknown } } | undefined
    // Started from a primer's context menu: that primer is already in the reaction.
    const initialPrimers =
      seed && typeof seed.name === 'string' && typeof seed.sequence === 'string' ? [{ name: seed.name, sequence: seed.sequence }] : undefined
    // The region is the range a right-click menu handed over (a feature or a part that is right-clicked but not selected is the region
    // all the same), else the selection; a bare caret is not a region. Without one the window offers chosen primers only.
    const region = validRegion(seed?.region, ctx.sequence.length) ?? ctx.selection ?? null
    // what the live Sequence View of a suggested pair needs from the window the region was selected in: its annotations and which of them its own map hides
    const slice = getSlice(ctx.editorName) as { sequenceData?: { features?: unknown; primers?: unknown }; annotationVisibility?: PcrPayload['visibility'] } | undefined
    const payload: PcrPayload = {
      sequence: ctx.sequence,
      circular: ctx.circular,
      docTitle: ctx.docTitle,
      initialPrimers,
      region,
      editorName: ctx.editorName,
      features: slice?.sequenceData?.features,
      primers: slice?.sequenceData?.primers,
      visibility: slice?.annotationVisibility,
    }
    return { title: `PCR: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <PcrWorkbenchView payload={payload as PcrPayload} api={api} />,
}
