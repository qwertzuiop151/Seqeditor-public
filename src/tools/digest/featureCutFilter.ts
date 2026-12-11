// Pure helper for Issue #258: clicking an annotation on the Digest vector map filters the Manual
// digest enzyme list to enzymes that cut exactly ONCE inside that annotation (origin-aware).
import { formatNumber } from '../../util/formatNumber'

export interface FeatureCutFilter {
  /** Index into the Digest window's active `plasmids` array. */
  plasmidIndex: number
  plasmidTitle: string
  /** Segment id on PlasmidMapView (for highlighting and click-again toggle-off). */
  segmentId: string
  featureName: string
  /** 0-based half-open [start, end) on 0..seqLen (matches TrackSegment). */
  start: number
  end: number
  wraps: boolean
  seqLen: number
}

/** True when 0-based cut position `pos` falls inside the half-open feature interval [start, end). */
export function isCutInFeature(pos: number, filter: Pick<FeatureCutFilter, 'start' | 'end' | 'wraps' | 'seqLen'>): boolean {
  if (!Number.isFinite(pos) || filter.seqLen <= 0) return false
  if (filter.wraps) {
    if (filter.start === filter.end) return true // full-circle feature
    return (pos >= filter.start && pos < filter.seqLen) || (pos >= 0 && pos < filter.end)
  }
  return pos >= filter.start && pos < filter.end
}

/** Number of cut sites of one enzyme that lie inside `filter`. */
export function cutsInFeatureCount(
  positions: readonly number[],
  filter: Pick<FeatureCutFilter, 'start' | 'end' | 'wraps' | 'seqLen'>,
): number {
  let count = 0
  for (const p of positions) {
    if (isCutInFeature(p, filter)) count += 1
  }
  return count
}

/** Issue #258 predicate: enzyme cuts strictly ONCE inside the clicked feature. */
export function matchesFeatureCutFilter(
  positions: readonly number[],
  filter: Pick<FeatureCutFilter, 'start' | 'end' | 'wraps' | 'seqLen'>,
): boolean {
  return cutsInFeatureCount(positions, filter) === 1
}

/** Human-readable 1-based range for the active feature filter badge. */
export function featureFilterRangeLabel(filter: Pick<FeatureCutFilter, 'start' | 'end' | 'wraps' | 'seqLen'>): string {
  const start1 = filter.start + 1
  const end1 = filter.end === 0 && filter.wraps ? filter.seqLen : filter.end
  return `${formatNumber(start1)}-${formatNumber(end1)} bp`
}

/** Short banner label describing the active feature cut filter. */
export function featureFilterSummary(filter: FeatureCutFilter, multiPlasmid: boolean): string {
  const on = multiPlasmid ? ` on ${filter.plasmidTitle}` : ''
  return `Cuts 1× in ${filter.featureName}${on} (${featureFilterRangeLabel(filter)})`
}
