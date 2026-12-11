// Pure helpers for Issue #259: detect checked features clipped at a Slide map selection edge
// and compute the tightest expanded construct region that includes all clipped features in full.
import type { MapFeature, MapInput } from './linearMap'

export interface ClippedFeatureInfo {
  id: string
  label: string
  shownBp: number
  fullBp: number
}

export interface SliceRegion {
  start: number
  end: number
  total: number
}

/** Checked features in `features` that were truncated by a selection boundary (`source.partial`). */
export function findClippedSelectedFeatures(
  features: readonly MapFeature[],
  onSet: ReadonlySet<number>,
  fullInput?: MapInput | null,
  labelOf?: (f: MapFeature) => string,
): ClippedFeatureInfo[] {
  const fullById = fullInput ? new Map(fullInput.features.map((f) => [f.id, f])) : null
  const out: ClippedFeatureInfo[] = []
  for (const f of features) {
    if (!onSet.has(f.index) || !f.source?.partial) continue
    const fullFeat = fullById?.get(f.id)
    const fallbackFull = f.source.start <= f.source.end
      ? f.source.end - f.source.start + 1
      : (fullInput?.length ?? 0) > 0
        ? fullInput!.length - f.source.start + 1 + f.source.end
        : f.length
    out.push({
      id: f.id,
      label: labelOf ? labelOf(f) : f.label,
      shownBp: f.length,
      fullBp: fullFeat?.length ?? Math.max(f.length, fallbackFull),
    })
  }
  return out
}

/**
 * Expand `region` (1-based inclusive, origin-aware) just enough to include the complete span of
 * every feature in `clippedIds`. Returns `null` when the whole construct is required.
 */
export function expandedRegionForClippedFeatures(
  fullInput: MapInput,
  region: SliceRegion,
  clippedIds: ReadonlySet<string>,
): SliceRegion | null {
  const n = fullInput.length
  if (n <= 0 || clippedIds.size === 0) return region
  const len0 = region.start <= region.end ? region.end - region.start + 1 : n - region.start + 1 + region.end
  let minOff = 0
  let maxOff = len0 - 1

  for (const ff of fullInput.features) {
    if (!clippedIds.has(ff.id)) continue
    for (const p of ff.parts) {
      const len = p.end - p.start + 1
      const o = ((p.start - region.start) % n + n) % n
      for (const from of [o, o - n]) {
        const to = from + len - 1
        // Only extend from parts that actually intersect the current selection window [0, len0 - 1].
        if (to >= 0 && from <= len0 - 1) {
          if (from < minOff) minOff = from
          if (to > maxOff) maxOff = to
        }
      }
    }
  }

  if (maxOff - minOff + 1 >= n) return null
  const newStart = (((region.start - 1 + minOff) % n) + n) % n + 1
  const newEnd = (((region.start - 1 + maxOff) % n) + n) % n + 1
  return { start: newStart, end: newEnd, total: n }
}

/** Concise warning summary for clipped selected features (no em-dashes). */
export function clippedWarningLabel(clipped: readonly ClippedFeatureInfo[]): string {
  if (clipped.length === 0) return ''
  if (clipped.length === 1) {
    const c = clipped[0]
    return `Clipped at selection edge: ${c.label} (${c.shownBp.toLocaleString('en-US')} of ${c.fullBp.toLocaleString('en-US')} bp)`
  }
  const names = clipped.slice(0, 2).map((c) => c.label).join(', ')
  const more = clipped.length > 2 ? ` +${clipped.length - 2}` : ''
  return `${clipped.length} features clipped at selection edge (${names}${more})`
}
