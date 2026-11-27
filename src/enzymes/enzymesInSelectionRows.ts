// What the "Enzymes cutting here" dialog lists and what it puts where the list goes (whole-app review 22.11.2026, findings
// enzymes-dialogs-and-panels-09 and -11). Pure, so the dialog's two decisions are tested without mounting it.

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
 * How many listed cuts the preview cannot draw. The preview holds only the selected bases as a LINEAR stretch, and OVE finds a cut there
 * only when the stretch holds the whole cut site: recognition site and both snips (`extentStart`..`extentEnd`, as OVE reports it for the
 * whole construct, in either orientation). It used to place the site at `cut - topSnipOffset`, which is right for a forward site only: a
 * reverse BsaI site inside the selection was counted as not shown, one cut off at the end was not (whole-app review packet 3,
 * enzymes-dialogs-and-panels-06/07). Cuts without an extent are not judged.
 */
export function cutsNotShown(
  cuts: readonly { name: string; extentStart?: number; extentEnd?: number }[],
  isListed: (name: string) => boolean,
  start: number,
  spanLen: number,
  seqLen: number,
): number {
  if (seqLen <= 0) return 0
  const off = (p: number) => (((p - start) % seqLen) + seqLen) % seqLen
  let n = 0
  for (const c of cuts) {
    if (!isListed(c.name) || c.extentStart == null || c.extentEnd == null) continue
    const a = off(c.extentStart)
    const b = off(c.extentEnd)
    if (a > b || b >= spanLen) n++
  }
  return n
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
