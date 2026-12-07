// Which stretch of a construct the RNA folding window folds: the start and end the user types (1-based, both included), the bases they name (over the origin on a circular construct) and the verdict on the
// stretch before any calculation starts (the length limit of foldLimits.ts). Pure, so the rules are tested without the window.
import { circSlice } from '../../util/circular'
import { foldLengthVerdict } from './foldLimits'
import { formatNumber } from '../../util/formatNumber'

export interface FoldRegion {
  /** First base, 1-based. */
  from: number
  /** Last base, 1-based; smaller than `from` only on a circular construct, where the region then runs over the origin. */
  to: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)))

/** The region the window opens with: the selection of the construct it was started on (0-based, both included), or the whole construct. */
export function openingRegion(selection: { start: number; end: number } | null, length: number): FoldRegion {
  if (selection && length > 0) return { from: clamp(selection.start + 1, 1, length), to: clamp(selection.end + 1, 1, length) }
  return { from: 1, to: Math.max(1, length) }
}

/** The number of bases of the region on a construct of `length` bases (0 for an end before the start on a linear construct). */
export function regionLength(length: number, region: FoldRegion, circular: boolean): number {
  if (length <= 0) return 0
  const from = clamp(region.from, 1, length)
  const to = clamp(region.to, 1, length)
  if (to >= from) return to - from + 1
  return circular ? length - from + 1 + to : 0
}

/** The bases of the region. */
export function regionBases(sequence: string, region: FoldRegion, circular: boolean): string {
  const length = regionLength(sequence.length, region, circular)
  return length > 0 ? circSlice(sequence, clamp(region.from, 1, sequence.length) - 1, length) : ''
}

export interface RegionVerdict {
  length: number
  allowed: boolean
  /** Why the region cannot be folded, as one sentence for the disabled button; null when it can. */
  reason: string | null
}

/** Whether the region can be folded: it has a start before its end (or crosses the origin of a circular construct) and lies within the length limit. */
export function regionVerdict(length: number, region: FoldRegion, circular: boolean): RegionVerdict {
  const n = regionLength(length, region, circular)
  if (length <= 0) return { length: 0, allowed: false, reason: 'The construct contains no sequence.' }
  if (n === 0) return { length: 0, allowed: false, reason: `The end (${formatNumber(region.to)}) lies before the start (${formatNumber(region.from)}); only a circular construct can be folded across its origin.` }
  const v = foldLengthVerdict(n)
  return { length: n, allowed: v.allowed, reason: v.reason }
}

/** The region as words for a heading: "412 to 2,271" (nt count separate). */
export const regionLabel = (region: FoldRegion): string => `${formatNumber(region.from)} to ${formatNumber(region.to)}`

/** The name of a folded region in a structure text: the title of the construct without spaces, then the positions. */
export function regionName(title: string, region: FoldRegion): string {
  const base = title.trim().replace(/\s+/g, '_') || 'sequence'
  return `${base}_${region.from}-${region.to}`
}
