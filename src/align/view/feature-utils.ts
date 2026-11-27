import type { Feature } from './types'

/** The lab's oligo names: "o", up to three letters, then one to four DIGITS (oDC210, oJF1500, o17). */
export const PRIMER_RE = /^o[A-Za-z]{0,3}\d{1,4}$/i

/**
 * Is this annotation a primer? Its TYPE decides (any type that names a primer: primer_bind,
 * PCR_primer). The name decides only where the type does not say what the annotation is
 * (misc_feature, or none): an oligo stored as a plain feature under its oligo name.
 *
 * The name pattern used to make the digits optional and to overrule the type, so "ori", "oriT",
 * "oriV", "ORF", "OCS" and "ompA" counted as primers: the origin of replication of 148 of the 180
 * plasmids of the lab's bank was drawn as a primer arrow in the primer colours, with a "Primer"
 * badge and without its type in the tooltip (whole-app review 22.11.2026).
 */
export function isPrimer(feat: Feature): boolean {
  if (/primer/i.test(feat.type)) return true
  const typeIsOpen = feat.type === '' || feat.type === 'misc_feature'
  return typeIsOpen && PRIMER_RE.test(feat.label)
}

// Split circular features (end < start) into two linear segments
export function linearizeFeatures(features: Feature[], seqLength: number): Feature[] {
  const result: Feature[] = []
  for (const feat of features) {
    if (feat.end < feat.start && seqLength > 0) {
      // Wraps around origin: split into [start..seqLength] and [1..end]
      result.push({ ...feat, end: seqLength })
      result.push({ ...feat, start: 1 })
    } else {
      result.push(feat)
    }
  }
  return result
}

// Okabe-Ito colorblind-safe palette
export const FEAT_COLORS: Record<string, string> = {
  CDS:          '#0072B2',
  gene:         '#E69F00',
  promoter:     '#009E73',
  terminator:   '#D55E00',
  rep_origin:   '#56B4E9',
  misc_feature: '#94a3b8',
  primer_bind:  '#CC79A7',
}
export const FEAT_PALETTE = ['#0072B2','#E69F00','#009E73','#D55E00','#56B4E9','#CC79A7','#F0E442']

export function featColor(type: string, idx: number): string {
  return FEAT_COLORS[type] ?? FEAT_PALETTE[idx % FEAT_PALETTE.length]
}

// Map 1-based original position to index in (possibly gapped) sequence
export function toAlignedIdx(origPos: number, seq: string): number {
  let count = 0
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] !== '-') count++
    if (count === origPos) return i
  }
  return seq.length - 1
}

// Pack features into lanes so non-overlapping features share a row
export function packFeatures(features: Feature[], seq: string, chPx: number) {
  const items: Array<{ feat: Feature; lane: number; x: number; w: number; idx: number }> = []
  const laneEnds: number[] = []
  features.forEach((feat, idx) => {
    const x = toAlignedIdx(feat.start, seq) * chPx
    const w = Math.max((toAlignedIdx(feat.end, seq) - toAlignedIdx(feat.start, seq) + 1) * chPx, 4)
    let lane = laneEnds.findIndex(end => end < x - 2)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = x + w + 2
    items.push({ feat, lane, x, w, idx })
  })
  return { items, laneCount: laneEnds.length }
}

/**
 * Re-pack only the features that reach into the visible window, so the feature track is as tall as
 * what is ON SCREEN rather than as tall as the construct's busiest region (issue #102: a plasmid
 * with 20-30 lanes spent half the window on a track showing five of them).
 *
 * The lanes assigned by `packFeatures` are global and therefore sparse in any given view — lanes
 * 0, 3, 7, 12, 19 occupied means 20 rows of height for five features. So the visible subset is
 * packed again from scratch, which is what makes the track compress. A feature can change lane
 * while scrolling; that is the price of the height following the content, and the alternative
 * (keep the global lane, shrink only when the high lanes leave the view) does not answer the
 * complaint.
 *
 * Returns a lane per item INDEX; an item not in the map is not in view and should not be drawn.
 */
export function packVisible(
  items: Array<{ x: number; w: number; idx: number }>,
  fromPx: number,
  toPx: number,
): { lanes: Map<number, number>; laneCount: number } {
  const lanes = new Map<number, number>()
  const laneEnds: number[] = []
  const visible = items
    .filter((i) => i.x + i.w >= fromPx && i.x <= toPx)
    .sort((a, b) => a.x - b.x || a.idx - b.idx)
  for (const it of visible) {
    let lane = laneEnds.findIndex((end) => end < it.x - 2)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = it.x + it.w + 2
    lanes.set(it.idx, lane)
  }
  return { lanes, laneCount: laneEnds.length }
}

// Greedy non-overlapping selection: largest features win
/**
 * What the overview strip under an alignment shows (issue #169): the largest features that do not
 * overlap, WITHOUT the `source` feature. A source spans the whole construct, so as the largest of
 * all it won every time and pushed every real feature off the strip.
 */
export function minimapFeatures(features: Feature[]): Feature[] {
  return selectLargestNonOverlapping(features.filter((f) => f.type.toLowerCase() !== 'source'))
}

export function selectLargestNonOverlapping(features: Feature[]): Feature[] {
  const sorted = [...features].sort((a, b) => (b.end - b.start) - (a.end - a.start))
  const placed: Feature[] = []
  for (const f of sorted) {
    if (!placed.some(p => f.start <= p.end && f.end >= p.start)) placed.push(f)
  }
  return placed
}
