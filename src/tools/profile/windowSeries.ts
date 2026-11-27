// A value per sliding window along a construct, reduced to what a plot of `columns` pixel columns can show: per column the lowest,
// mean and highest value of all windows in it. Shared by the GC profile (issue #50) and the Local structure profile (issue #217).
//
// RESOLUTION (user, 2026-07-25): every window position is evaluated and the full series is aggregated per column, so a narrow dip
// still reaches the plot as a spike; sampling one window per pixel dropped exactly what a small window is for.
// A value is reported at the window's CENTRE; on a circular molecule the windows walk across the origin.

/** One plotted column: the range of values of all windows that fall in it. */
export interface ProfileBand {
  /** 1-based centre position this column stands for. */
  position: number
  min: number
  mean: number
  max: number
}

export interface ProfilePoint {
  /** 1-based centre of the window, in the coordinates the editor shows. */
  position: number
  value: number
}

export interface WindowSeriesBands {
  bands: ProfileBand[]
  /** The single lowest / highest window in the WHOLE series (not just the plotted columns). */
  min: ProfilePoint | null
  max: ProfilePoint | null
}

/**
 * `valueAt(start)` is the value of the window starting at 0-based `start`, for start = 0 .. positions - 1, or null where the window
 * holds nothing to score. Circular: positions = len, linear: len - window + 1.
 */
export function bandsOfWindowSeries(
  valueAt: (start: number) => number | null,
  positions: number,
  window: number,
  len: number,
  columns: number,
): WindowSeriesBands {
  const bands: ProfileBand[] = []
  let min: ProfilePoint | null = null
  let max: ProfilePoint | null = null
  let colIdx = 0
  let lastCentre = 0
  let colMin = Infinity
  let colMax = -Infinity
  let colSum = 0
  let colCount = 0
  let colPositionSum = 0
  const flush = () => {
    if (!colCount) return
    bands.push({ position: Math.round(colPositionSum / colCount), min: colMin, max: colMax, mean: colSum / colCount })
    colMin = Infinity
    colMax = -Infinity
    colSum = 0
    colCount = 0
    colPositionSum = 0
  }
  const half = Math.floor(window / 2)
  for (let start = 0; start < positions; start++) {
    const value = valueAt(start)
    const centre = ((start + half) % len) + 1
    if (value != null) {
      if (!min || value < min.value) min = { position: centre, value }
      if (!max || value > max.value) max = { position: centre, value }
    }
    const thisCol = Math.min(columns - 1, Math.floor((start / positions) * columns))
    // A column ends where the next one begins, AND WHERE THE CENTRES PASS THE ORIGIN: on a circle the centres of the last windows lie
    // behind the origin (…, 999, 1000, 1, 2), and one column holding both sides was plotted at the AVERAGE of its positions, in the
    // middle of the molecule (whole-app review 22.11.2026). The column is closed at the origin, so every band lies among its own windows.
    const passedOrigin = centre < lastCentre
    lastCentre = centre
    if (thisCol !== colIdx || passedOrigin) {
      flush()
      colIdx = thisCol
    }
    if (value != null) {
      colMin = Math.min(colMin, value)
      colMax = Math.max(colMax, value)
      colSum += value
      colCount++
      colPositionSum += centre
    }
  }
  flush()
  bands.sort((a, b) => a.position - b.position)
  return { bands, min, max }
}

/** The window (0-based inclusive) a plot position stands for — what gets selected in the editor when the user clicks the chart.
 *  On a CIRCULAR molecule the profile walks across the origin, so the window whose centre is near the origin wraps: it is returned
 *  as an origin-spanning range (start > end, a project rule), the very bases the plotted value came from (whole-app review,
 *  tools-misc-electron-main-scripts-13). */
export function windowRangeAt(position1Based: number, window: number, len: number, circular = false): { start: number; end: number } {
  const w = Math.max(1, Math.min(window, len))
  if (circular && len > 0) {
    const half = Math.floor(w / 2)
    const start = (((position1Based - 1 - half) % len) + len) % len
    return { start, end: (start + w - 1) % len }
  }
  // Near an end the window SLIDES inward rather than being cut short: the selection must still be the stretch the plotted value was
  // computed from.
  const start = Math.max(0, Math.min(position1Based - 1 - Math.floor(w / 2), len - w))
  return { start, end: start + w - 1 }
}

/** The band whose position is nearest to a plot position (bands sorted by position; binary search, whole-app review,
 *  tools-misc-electron-main-scripts-09). */
export function nearestBand<B extends { position: number }>(bands: readonly B[], position: number): B | null {
  if (!bands.length) return null
  let lo = 0
  let hi = bands.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bands[mid].position < position) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && position - bands[lo - 1].position <= bands[lo].position - position) return bands[lo - 1]
  return bands[lo]
}
