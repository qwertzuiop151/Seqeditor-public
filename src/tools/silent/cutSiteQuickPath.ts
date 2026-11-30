// The quick path from a cut site to Silent mutations: the entry "Remove site by silent mutation…" of the right-click menu of a cut site on the Sequence Map (beside OVE's "View Cut Site Properties").
// It opens the Silent mutations window with THAT site already chosen, so the enzyme need not be looked for in a list: the coding annotation that holds the site is selected (the search range of the window, so that every site of the enzyme in it is offered) and the enzyme is the seed
// of the sites to remove. The entry is offered only where the site can be removed by a synonymous change at all: the whole recognition site lies inside a CDS or gene annotation, in one exon of it.
//
// This file is the one definition of the entry: its label, when it is offered, what it hands the tool. The menu (workspace/DocPane.tsx) and the window read it from here.
import { codingFramesForSelection, type CodingFrame, type FrameFeature } from '../../util/readingFrame'
import { offsetInRange } from '../../util/rangeGeometry'

/** The id of the tool the entry starts (the registry's own, tools/registry.ts). */
export const SILENT_MUTATIONS_TOOL_ID = 'silent-mutations'

/** The label of the entry. It ends in an ellipsis because the entry opens a window, as the other entries of the right-click menus do. */
export const REMOVE_SITE_MENU_LABEL = 'Remove site by silent mutation…'

/** What the entry hands the tool as the seed of the launch: the enzyme whose site is to be removed. */
export interface SilentSiteSeed {
  enzyme: string
}

/** The seed as the tool reads it from the launch context (`ToolContext.seed` is `unknown`: each tool reads only the shape it knows). */
export function silentSiteSeedOf(seed: unknown): SilentSiteSeed | undefined {
  const enzyme = (seed as { enzyme?: unknown } | null | undefined)?.enzyme
  return typeof enzyme === 'string' && enzyme.trim() !== '' ? { enzyme: enzyme.trim() } : undefined
}

/** A cut site as OVE hands it to the right-click override of the Sequence Map: the two fields the entry reads (the enzyme's name, and the recognition site, 0-based inclusive, `start > end` across the origin). */
export interface RightClickedCutsite {
  name?: string
  recognitionSiteRange?: { start?: number; end?: number }
}

/** Does the whole recognition site lie in ONE stretch of the coding region of `frame`: its range, or one exon of a joined feature (a site that runs from one exon into the next is no site of the coding sequence). */
function siteLiesInFrame(frame: CodingFrame, site: { start: number; end: number }, seqLen: number): boolean {
  const stretches = frame.segments ?? [{ start: frame.start, end: frame.end }]
  return stretches.some((s) => {
    const first = offsetInRange(site.start, s.start, s.end, seqLen)
    const last = offsetInRange(site.end, s.start, s.end, seqLen)
    return first !== null && last !== null && first <= last
  })
}

/**
 * Where the entry applies: for the cut site right-clicked, the range to select (its recognition site) and the seed for the tool, or null where the entry is not offered. It is offered where the whole recognition
 * site lies inside a CDS or gene annotation (the definition of the tool: an amino acid can only be kept inside a coding region), whatever the strand of the gene and the strand of the site.
 */
export function siteRemovalTarget(
  features: FrameFeature[],
  cutsite: RightClickedCutsite | undefined,
  seqLen: number,
): { range: { start: number; end: number }; seed: SilentSiteSeed } | null {
  const name = cutsite?.name?.trim()
  const r = cutsite?.recognitionSiteRange
  if (!name || !r || !Number.isInteger(r.start) || !Number.isInteger(r.end) || (r.start as number) < 0 || (r.end as number) < 0 || seqLen <= 0) return null
  const site = { start: r.start as number, end: r.end as number }
  // The range handed over is the WHOLE coding annotation that holds the site, not the site: the window searches only its range, and whoever removes one site of an enzyme does not want
  // the other sites of that enzyme in the same coding region (29.11.2026). The reading frame is that annotation's, the same as for the clicked site.
  const frame = codingFramesForSelection(features, site, seqLen).find((f) => siteLiesInFrame(f, site, seqLen))
  return frame ? { range: { start: frame.start, end: frame.end }, seed: { enzyme: name } } : null
}
