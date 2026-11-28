// The ranges an annotation really covers (the rule was written out in the .sbd writer and in the reverse complement of a selection, and nine places read `locations` in
// their own way, three of them check the numbers and three differ in how many ranges make a join).

/** One range of an annotation: 0-based, inclusive, `end` before `start` where it crosses the origin of a circle. */
export interface FeatureSpan {
  start: number
  end: number
}

/**
 * The ranges the annotation covers, in the order it lists them: its `locations` where it is joined (the exons of `join(100..200,300..400)`, NOT the introns between them; a join has at
 * least two), else its one range from `start` to `end`.
 */
export function spansOfFeature(f: { start: number; end: number; locations?: readonly FeatureSpan[] | null }): FeatureSpan[] {
  return f.locations && f.locations.length > 1 ? [...f.locations] : [{ start: f.start, end: f.end }]
}

/**
 * The exons of a joined annotation as the file or the editor gave them (`locations` of unknown shape): the ranges whose start and end are numbers, in the order they are listed, where there are two or more of
 * them; none for an ordinary annotation, and none where only one range can be read (a join has at least two). The one reader of an annotation's `locations` that takes what a parser or the library index holds
 * (Custom cloning's parts, the library index and the Golden Gate fragments read it here).
 */
export function joinedSegmentsOf(locations: unknown): FeatureSpan[] {
  if (!Array.isArray(locations)) return []
  const out = locations.map((l) => ({ start: Number((l as { start?: unknown })?.start), end: Number((l as { end?: unknown })?.end) })).filter((l) => Number.isFinite(l.start) && Number.isFinite(l.end))
  return out.length >= 2 ? out : []
}
