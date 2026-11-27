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
