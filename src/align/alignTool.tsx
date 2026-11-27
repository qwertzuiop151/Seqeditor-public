// "Align sequencing reads" as a ToolDef (registered in ../tools/registry.ts).
//
// The construct in the focused window is the REFERENCE; the reads are picked inside the result
// window, because Sanger reads arrive as a bundle of .ab1 files from the sequencing service and
// nobody opens eight windows first. That is why the reads do NOT come from `ctx.openSequences`.
import type { ToolDef, ToolContext, ToolResult } from '../tools/toolTypes'
import { getSeqData } from '../ove/selectors'
import AlignmentToolView, { type AlignPayload } from './view/AlignmentToolView'
import { linearizeFeatures } from './view/feature-utils'
import type { Feature } from './view/types'

/**
 * The construct's annotations, in the 1-based shape the ported panel draws.
 *
 * AN ORIGIN-SPANNING FEATURE IS SPLIT INTO ITS TWO PIECES. On a circular construct such a feature
 * is stored with `end < start`, and the packer turns that into a NEGATIVE width, which it clamps to
 * a 4-pixel stub: pDC070's own `rep_origin` (436 bp) and its `source` (884 bp) were both drawn as
 * 4 px. `linearizeFeatures` existed for this and had no caller in the app.
 */
function referenceFeatures(editorName: string, seqLength: number, fileName: string): Feature[] {
  const data = getSeqData(editorName) as
    | { features?: Record<string, any> | any[]; primers?: Record<string, any> | any[] }
    | undefined
  const list = (v: unknown) => (Array.isArray(v) ? v : Object.values((v ?? {}) as Record<string, unknown>))
  // THE `source` FEATURE IS NAMED AFTER THE FILE (2026-09-27: "nimm Dateiname"). It spans
  // the whole construct and carries whatever name the FILE states — a LOCUS or organism text that is
  // wrong on essentially every construct here ("plasmid", "synthetic DNA construct", an old name).
  // In the alignment it is the one bar across the whole Overview, so its label is the name read.
  const shownName = fileName.replace(/\.[^.]+$/, '')
  const feats = [...list(data?.features), ...list(data?.primers)].map((f: any) => ({
    type: String(f.type ?? 'misc_feature'),
    label: String(f.type ?? '').toLowerCase() === 'source' ? shownName : String(f.name ?? f.label ?? f.type ?? ''),
    start: (f.start ?? 0) + 1, // the editor is 0-based inclusive, these components are 1-based
    end: (f.end ?? 0) + 1,
    strand: f.forward === false || f.strand === -1 ? -1 : 1,
  }))
  return linearizeFeatures(feats, seqLength)
}

export const alignTool: ToolDef = {
  id: 'align-reads',
  label: 'Align sequencing reads',
  resultKind: 'align-reads',
  needs: { target: 'a reference construct and sequencing reads (.ab1, FASTA, FASTQ, GenBank)', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  // No 'consensus' here: the panel has none (issue #104), and barItemSearch shows the matched
  // keyword as the reason a row was found — it would print the removed concept back at the user.
  keywords: ['sanger', 'sequencing', 'ab1', 'fastq', 'whole plasmid', 'chromatogram', 'trace', 'alignment', 'reads', 'variant', 'verify', 'coverage'],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning(
        'The construct contains no sequence.',
        'Align sequencing reads',
      )
      return null
    }
    const payload: AlignPayload = {
      editorName: ctx.editorName,
      docTitle: ctx.docTitle,
      reference: ctx.sequence,
      referenceName: ctx.docTitle,
      referenceFeatures: referenceFeatures(ctx.editorName, ctx.sequence.length, ctx.docTitle),
      circular: Boolean((getSeqData(ctx.editorName) as { circular?: boolean } | undefined)?.circular),
    }
    return { title: `Alignment: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <AlignmentToolView payload={payload as AlignPayload} api={api} />,
}
