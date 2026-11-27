// BL-11 — greedy interval stacking for the single-lane map.
//
// All features/primers live on ONE lane; where they overlap they are packed
// into stacked rows and the lane height is the deepest stack. This is the
// classic "interval partitioning" problem: processing intervals in start order
// and placing each in the first row it does not overlap yields the MINIMUM row
// count, which equals the maximum overlap depth. Origin-wrapping intervals (a
// circular feature with end < start) are decomposed into a tail + head segment
// so overlap is detected correctly around the origin; first-fit stays overlap-
// free for those too (not provably minimal in pathological wrap cases, but the
// map never draws two annotations on top of each other).
//
// Pure module — no store/CSS — fully unit-testable.

export interface Interval {
  start: number // 0-based inclusive
  end: number // 0-based inclusive
}

// Decompose an origin-wrapping interval into linear segments. Needs seqLen to
// know where the tail ends; without seqLen an end<start interval is treated as
// a normal (possibly degenerate) linear interval.
function toSegments(iv: Interval, seqLen?: number): Interval[] {
  if (seqLen != null && iv.end < iv.start) {
    return [
      { start: iv.start, end: seqLen - 1 },
      { start: 0, end: iv.end },
    ]
  }
  return [iv]
}

function segOverlap(a: Interval, b: Interval): boolean {
  // inclusive endpoints; abutting intervals (a.end + 1 === b.start) do NOT overlap
  return a.start <= b.end && b.start <= a.end
}

export function intervalsOverlap(a: Interval, b: Interval, seqLen?: number): boolean {
  const sa = toSegments(a, seqLen)
  const sb = toSegments(b, seqLen)
  for (const x of sa) for (const y of sb) if (segOverlap(x, y)) return true
  return false
}

export interface StackResult {
  rows: number[] // row index per input interval, in the ORIGINAL input order
  rowCount: number // deepest stack == number of rows used
}

/**
 * Assign each interval a row via first-fit lane packing in start order.
 * @param intervals inclusive 0-based intervals
 * @param seqLen    sequence length; pass it for circular sequences so wrapping
 *                  intervals are handled around the origin. Omit for linear.
 */
export function assignRows(intervals: Interval[], seqLen?: number): StackResult {
  const order = intervals
    .map((_, i) => i)
    .sort((i, j) => {
      const d = intervals[i].start - intervals[j].start
      return d !== 0 ? d : intervals[i].end - intervals[j].end
    })
  if (!fastPathApplies(intervals, seqLen)) return assignRowsPairwise(intervals, order, seqLen)

  // ONE SUMMARY PER ROW instead of a check against every member (performance review 04.11.2026: the pairwise
  // check made this quadratic, 235 ms for 10 000 annotations, and it reruns on every edit while a custom map is
  // shown). Same rows as the pairwise check, because intervals arrive in start order:
  //  - a linear member m (m.start <= x.start) overlaps x exactly when m.end >= x.start, so a row needs its largest end;
  //  - a wrapping member runs from its start to the last base, so it overlaps every later interval: the row is closed;
  //  - a wrapping x also covers [0, x.end], which meets the row's first (smallest) start when that is <= x.end.
  // stacking.test.ts holds this against the pairwise check on random data.
  const rows = new Array<number>(intervals.length).fill(0)
  const maxEnd: number[] = []
  const minStart: number[] = []
  const closed: boolean[] = []
  for (const idx of order) {
    const x = intervals[idx]
    const wraps = seqLen != null && x.end < x.start
    let r = 0
    for (; r < maxEnd.length; r++) {
      if (closed[r]) continue
      if (maxEnd[r] >= x.start) continue
      if (wraps && minStart[r] <= x.end) continue
      break
    }
    if (r === maxEnd.length) {
      maxEnd.push(-1)
      minStart.push(x.start)
      closed.push(false)
    }
    rows[idx] = r
    if (wraps) closed[r] = true
    else maxEnd[r] = Math.max(maxEnd[r], x.end)
  }
  return { rows, rowCount: maxEnd.length }
}

/** The summary above holds for intervals inside the sequence (and, without a length, for proper intervals only). */
function fastPathApplies(intervals: Interval[], seqLen?: number): boolean {
  for (const iv of intervals) {
    if (seqLen == null) { if (iv.end < iv.start) return false; continue }
    if (iv.start < 0 || iv.end < 0 || iv.start > seqLen - 1 || iv.end > seqLen - 1) return false
  }
  return true
}

/** The original first-fit with a pairwise overlap check, for inputs outside the fast path. */
function assignRowsPairwise(intervals: Interval[], order: number[], seqLen?: number): StackResult {
  const rows = new Array<number>(intervals.length).fill(0)
  const rowMembers: number[][] = [] // interval indices per row

  for (const idx of order) {
    let placed = false
    for (let r = 0; r < rowMembers.length; r++) {
      const conflict = rowMembers[r].some((m) =>
        intervalsOverlap(intervals[idx], intervals[m], seqLen),
      )
      if (!conflict) {
        rowMembers[r].push(idx)
        rows[idx] = r
        placed = true
        break
      }
    }
    if (!placed) {
      rows[idx] = rowMembers.length
      rowMembers.push([idx])
    }
  }

  return { rows, rowCount: rowMembers.length }
}
