// The region of a PCR window taken from the selection that is on the map NOW. PCR started without a selection used to grey Suggested and Design, with the reason in a tooltip only; the
// two views that carry the value of the window were gated by something to be done BEFORE starting the module. Now they can be chosen at any time, and the button "Use selection of <construct>" takes the
// range that is selected in the window the module was started from. The window works on the snapshot of the sequence it was started with, so the live construct has to still be that sequence.
import { validRegion } from './pcrWorkbench'

export type LiveRegion = { region: { start: number; end: number } } | { reason: string }

/**
 * The answer to "use the selection of the construct": the selected range, or the reason there is none. `liveSequence` is the sequence the window the module was started from holds now (undefined: the
 * window is no longer open), `snapshot` the one the module window works on. The range is validated against the snapshot (an origin-spanning range, start > end, is valid). Pure.
 */
export function chooseLiveRegion(selection: { start: number; end: number } | null, liveSequence: string | undefined, snapshot: string, docTitle: string): LiveRegion {
  if (liveSequence === undefined) return { reason: `${docTitle} is no longer open. Start PCR from an open construct.` }
  if (liveSequence.toUpperCase() !== snapshot.toUpperCase()) return { reason: `${docTitle} has changed since PCR was started. Start PCR again.` }
  const region = validRegion(selection, snapshot.length)
  if (!region) return { reason: `No region is selected in ${docTitle}. Select a region or feature on its map.` }
  return { region }
}

/** Reads the selection of `editorName` now. The editor store is loaded on demand (its graph drags the OVE styles, which the node tests cannot load). */
export async function readLiveRegion(editorName: string, snapshot: string, docTitle: string): Promise<LiveRegion> {
  const { getSeqData, getSelectionRange } = await import('../../ove/selectors')
  const live = (getSeqData(editorName)?.sequence as string | undefined) ?? undefined
  return chooseLiveRegion(getSelectionRange(editorName), live, snapshot, docTitle)
}
