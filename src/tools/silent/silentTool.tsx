// Silent mutations (#81) as a ToolDef.
//
// IT REQUIRES A CDS OR GENE ANNOTATION OVERLAPPING THE SELECTION, and refuses without one. That is
// not caution, it is the definition (2026-07-29): an amino acid can only be preserved inside a CDS or gene,
// so there is no non-CDS case. Outside a coding feature there is
// no protein to preserve, so a "silent" mutation is just a mutation, and a tool that offered one
// would be making a claim it cannot support.
//
// The selection therefore no longer sets the reading frame — it sets the SEARCH RANGE. The frame and
// the strand come from the annotation. The earlier build took the frame from the selection start,
// which is wrong by one or two bases as soon as the user selects a stretch INSIDE a gene, and wrong
// entirely for a gene on the reverse strand — both silently, because the "protein unchanged" check
// then runs in the same wrong frame and agrees with itself.
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import SilentMutationsView, { type SilentPayload } from './SilentMutationsView'

import { getSeqData } from '../../ove/selectors'
import { codingFramesForSelection, frameFeaturesOf, type FrameFeature } from '../../util/readingFrame'
import { silentSiteSeedOf } from './cutSiteQuickPath'

/** OVE keeps features as a LIVE id-keyed object, not an array — normalise before use (frameFeaturesOf: the exons of a joined feature come along). */
function featuresOf(editorName: string): FrameFeature[] {
  const sd = getSeqData(editorName) as { features?: Record<string, unknown> } | undefined
  return frameFeaturesOf(sd?.features)
}

export const silentMutationsTool: ToolDef = {
  id: 'silent-mutations',
  label: 'Silent mutations',
  resultKind: 'silent',
  needs: { target: 'a selection within a coding region', gate: 'selection' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: [
    'silent mutation',
    'synonymous',
    'remove restriction site',
    'introduce restriction site',
    'screening marker',
    'site-directed mutagenesis',
    'GC content',
    'same protein',
  ],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    const sel = ctx.selection
    if (!sel) {
      window.toastr?.warning(
        'Select a region within a CDS or gene first.',
        'Silent mutations',
      )
      return null
    }
    const frames = codingFramesForSelection(featuresOf(ctx.editorName), sel, ctx.sequence.length)
    // Say what was actually checked: this is "no coding annotation overlaps the
    // selection", not "the selection is too short" or "this is not a coding sequence".
    if (frames.length === 0) {
      window.toastr?.warning(
        'The selection does not overlap a CDS or gene annotation.',
        'Silent mutations',
      )
      return null
    }
    const payload: SilentPayload = {
      sequence: ctx.sequence.toUpperCase(),
      seqLen: ctx.sequence.length,
      selection: sel,
      frames,
      docTitle: ctx.docTitle,
      editorName: ctx.editorName,
      // the right-click menu of a cut site starts the window with that site's enzyme chosen (cutSiteQuickPath.ts); every other start has no seed
      siteSeed: silentSiteSeedOf(ctx.seed),
    }
    const lead = frames[0]
    return {
      // The window is named after the coding region it preserves; how many reading frames overlap
      // the selection is a detail the frame picker inside shows ("(4 frames)" in the title read as
      // jargon, UX review 09.10.).
      title: `Silent mutations: ${lead.featureName}`,
      payload,
    }
  },
  renderResult: (payload, api) => <SilentMutationsView payload={payload as SilentPayload} api={api} />,
}
