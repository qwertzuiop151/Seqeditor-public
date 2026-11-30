// What the "Enzymes cutting here" dialog lists and what it puts where the list goes (whole-app review 22.11.2026, findings
// enzymes-dialogs-and-panels-09 and -11). Pure, so the dialog's two decisions are tested without mounting it.

import { mod } from '../util/circular'
import { rangeLength } from '../util/rangeGeometry'

/**
 * The rows that are listed: at most `max`, in the order given, but a TICKED enzyme is always among them.
 *
 * The list is sorted with the rare cutters first and cut off after `max` rows. A ticked frequent cutter (found through the name filter,
 * which was then cleared) ranked behind the cut: it vanished from the list and from the preview, and "Add 1 to map" added nothing, while
 * the footer still counted it. The limit therefore applies to the rows that are NOT ticked; ticked rows take their places first.
 */
export function listedRows<T extends { name: string }>(kept: readonly T[], isTicked: (name: string) => boolean, max: number): T[] {
  let unticked = max - kept.filter((r) => isTicked(r.name)).length
  return kept.filter((r) => isTicked(r.name) || unticked-- > 0)
}

/**
 * What stands where the enzymes go: the spinner while the background scan of the construct has not landed, the sentence only when the
 * scan HAS finished and found nothing, the list otherwise. The sentence used to be chosen first, on an empty list; the list is empty
 * while the scan runs, so a dialog over a large construct stated "No cut sites in the selection." until the result arrived.
 */
export function dialogBody(cutsReady: boolean, enzymeCount: number): 'pending' | 'none' | 'list' {
  if (!cutsReady) return 'pending'
  return enzymeCount === 0 ? 'none' : 'list'
}

/**
 * The stretch the preview shows: the selection, grown at either edge JUST enough to hold the whole cut site (recognition site and both
 * snips, `extentStart`..`extentEnd` as OVE reports it for the whole construct, either orientation) of every TICKED enzyme's cut in the
 * selection (29.11.2026: the preview holds a linear stretch, and OVE finds a cut there only when the stretch holds the whole site; AdeI's
 * site began six bases before a selection whose first base follows its cut, so ticking AdeI drew nothing). Unticking shrinks it again.
 *
 * `lead`/`tail` are the bases added before and after the selection. A circular construct wraps across the origin; the stretch never
 * becomes longer than the construct. A linear one is clamped at its ends (OVE reports no cut whose site runs past an end, so the clamp
 * does not cut a site short). Returned in construct coordinates, 0-based inclusive, `start > end` across the origin.
 */
export function previewStretch(
  cuts: readonly { name: string; position: number; extentStart?: number; extentEnd?: number }[],
  isTicked: (name: string) => boolean,
  selection: { start: number; end: number },
  seqLen: number,
  circular: boolean,
): { start: number; end: number; lead: number; tail: number } {
  const { start, end } = selection
  if (seqLen <= 0) return { start, end, lead: 0, tail: 0 }
  const spanLen = rangeLength(start, end, seqLen)
  // signed distance from one position to another: the shorter way round on a circle, plain on a line
  const delta = (from: number, to: number) => {
    if (!circular) return to - from
    const d = mod(to - from, seqLen)
    return d > seqLen / 2 ? d - seqLen : d
  }
  let lead = 0
  let tail = 0
  for (const c of cuts) {
    if (!isTicked(c.name) || c.extentStart == null || c.extentEnd == null) continue
    const at = circular ? mod(c.position - start, seqLen) : c.position - start
    lead = Math.max(lead, -(at + delta(c.position, c.extentStart)))
    tail = Math.max(tail, at + delta(c.position, c.extentEnd) - (spanLen - 1))
  }
  if (circular) {
    lead = Math.min(lead, seqLen - spanLen)
    tail = Math.min(tail, seqLen - spanLen - lead)
    return { start: mod(start - lead, seqLen), end: mod(end + tail, seqLen), lead, tail }
  }
  lead = Math.min(lead, start)
  tail = Math.min(tail, seqLen - 1 - end)
  return { start: start - lead, end: end + tail, lead, tail }
}

/**
 * The sentence under the preview for ticked cuts it still cannot draw: a site that does not fit even in the grown stretch (only when the
 * stretch has reached the length of a circular construct). Null when every ticked cut is drawn, which is the normal case. The names follow
 * the list's order (`tickedInOrder`), each once.
 */
export function notShownLine(
  cuts: readonly { name: string; extentStart?: number; extentEnd?: number }[],
  tickedInOrder: readonly string[],
  stretch: { start: number; end: number },
  seqLen: number,
): string | null {
  if (seqLen <= 0) return null
  const ticked = new Set(tickedInOrder.map((n) => n.toLowerCase()))
  const len = rangeLength(stretch.start, stretch.end, seqLen)
  const off = (p: number) => mod(p - stretch.start, seqLen)
  const outside = cuts.filter((c) => {
    if (!ticked.has(c.name.toLowerCase()) || c.extentStart == null || c.extentEnd == null) return false
    const a = off(c.extentStart)
    const b = off(c.extentEnd)
    return a > b || b >= len
  })
  if (outside.length === 0) return null
  const hit = new Set(outside.map((c) => c.name.toLowerCase()))
  const names = tickedInOrder.filter((n, i) => hit.has(n.toLowerCase()) && tickedInOrder.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i)
  const n = outside.length
  return `${n} cut${n === 1 ? '' : 's'} not shown above (${names.join(', ')}): the recognition site does not fit in the stretch shown.`
}

/**
 * Where the preview goes when an enzyme is ticked: its FIRST cut in the selection, counted from the selection's start. For a selection
 * across the origin the cuts sorted by absolute position put the one near base 0 first, which lies AFTER the part before the origin
 * (whole-app review packet 3, enzymes-dialogs-and-panels-08); the offsets are what the selection's order is.
 */
export function firstCutOffset(rows: readonly { name: string; positions: readonly number[] }[], name: string): number | null {
  const row = rows.find((r) => r.name.toLowerCase() === name.toLowerCase())
  if (!row || !row.positions.length) return null
  return Math.min(...row.positions)
}
