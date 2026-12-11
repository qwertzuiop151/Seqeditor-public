// "Linear map": a one-slide PowerPoint linear map of a construct, every box exactly as wide as its bases, the annotations chosen by clicking
// them in the sequence view (2026-11-19). Its own window (by decision), so a region selected in the construct is taken over at the
// start. Registered in ../registry.ts, described in workspace/moduleCatalog.ts (work in progress); plan: docs/plans/SeqEditor_Linear-Map-Module_Plan.md.
import { lazy, Suspense } from 'react'
import type { ToolContext, ToolDef, ToolResult } from '../toolTypes'
import { getSeqData } from '../../ove/selectors'
import { mapInputFromSequenceData, sliceMapInput } from './linearMap'
import { bioperlBinomialFromHeader } from '../ogdraw/ogdrawRecord'
import type { LinearMapPayload } from './LinearMapView'

const LinearMapView = lazy(() => import('./LinearMapView'))

export const linearMapTool: ToolDef = {
  id: 'linear-map',
  // N4 NAMING PROPOSAL (UI prototype 28.11.2026, his decision): the module shared its name with the editor tab "Linear Map" while it
  // makes the PowerPoint slide; named after its result. Revert to 'Linear map' if he keeps the old name.
  label: 'Slide map (PowerPoint)',
  resultKind: 'linear-map',
  needs: { target: 'a construct or a selected region', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['PowerPoint', 'slide', 'figure', 'to scale', 'pptx', 'presentation', 'export'],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    const sd = getSeqData(ctx.editorName)
    const header = sd as { circular?: boolean; definition?: string; description?: string; extraLines?: string[]; name?: string; originalLocations?: Record<string, string[]> } | null | undefined
    const input = mapInputFromSequenceData((sd ?? { sequence: ctx.sequence }) as Parameters<typeof mapInputFromSequenceData>[0])
    if (!input.length) {
      window.toastr?.warning('The construct contains no sequence.', 'Slide map')
      return null
    }
    // with a selection the window holds ONLY the selection (2026-11-19: only the selection is shown, logically);
    // one across the origin of a circular construct is a stretch like any other
    const sel = ctx.selection && (ctx.selection.start <= ctx.selection.end || ctx.circular) ? ctx.selection : null
    const region = sel ? { start: sel.start + 1, end: sel.end + 1, total: input.length } : null
    const payload: LinearMapPayload = {
      editorName: ctx.editorName,
      docTitle: ctx.docTitle,
      input: region ? sliceMapInput(input, region.start, region.end) : input,
      fullInput: region ? input : undefined,
      region,
      // what the OGDRAW drawing needs beside the annotations (issue #216): the header fields of its centre text, the topology, and the
      // location strings as the file wrote them (per-part strands of a join)
      ogdraw: {
        circular: !!header?.circular,
        definition: String(header?.definition ?? header?.description ?? ''),
        organism: bioperlBinomialFromHeader(header?.extraLines),
        locusName: String(header?.name ?? ctx.docTitle),
        originalLocations: header?.originalLocations,
      },
      openConstructs: ctx.openSequences.map((s) => ({ editorName: s.editorName, title: s.title, length: s.sequence.length })),
    }
    return { title: `Slide map: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload) => (
    <Suspense fallback={null}>
      <LinearMapView payload={payload as LinearMapPayload} />
    </Suspense>
  ),
}
