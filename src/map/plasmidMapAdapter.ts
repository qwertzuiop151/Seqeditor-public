// Pure adapters bridging SeqEditor's canonical map annotations and cut sites
// into the unified PlasmidMapView data model (TrackSegment / TrackMarker).
// Pure module — zero OVE/Redux/CSS imports, unit-testable in Node.
import type { MapAnnotation } from './annotations'
import { clusterCutsites, cutsiteTitle } from './cutsiteLabels'
import { cutsiteColor, shapeKindFor } from './shapes'
import type { CutsiteMark } from './useCutsites'
import type { TrackDirection, TrackMarker, TrackSegment } from './ringTrackLayout'
import type { Enzyme } from '../enzymes/enzymeTypes'
import { cutPositionsByEnzyme } from '../tools/digest/digestModel'

function directionOf(ann: MapAnnotation): TrackDirection {
  const kind = shapeKindFor(ann)
  if (kind === 'thin-line' || ann.directionality === 'none') return 'none'
  if (ann.directionality === 'bi') return 'bi'
  return ann.forward ? 'cw' : 'ccw'
}

/**
 * Convert normalized SeqEditor annotations (0-based inclusive [start, end]) and their pre-stacked
 * rows into TrackSegments (half-open [start, end + 1] on 0..seqLen).
 */
export function annotationsToTrackSegments(
  annotations: readonly MapAnnotation[],
  rows: readonly number[],
  seqLen: number,
): TrackSegment[] {
  if (seqLen <= 0) return []
  return annotations.map((ann, i) => {
    const start = Math.max(0, Math.min(seqLen - 1, ann.start))
    const endInc = Math.max(0, Math.min(seqLen - 1, ann.end))
    const fullCircle = (ann.wraps && endInc === start - 1) || (!ann.wraps && start === 0 && endInc === seqLen - 1)
    const end = fullCircle ? start : (endInc + 1) % seqLen === 0 && !ann.wraps ? seqLen : (endInc + 1) % seqLen
    const kind = shapeKindFor(ann) === 'thin-line' ? 'thin' : 'band'
    const detailParts: string[] = []
    if (ann.type) detailParts.push(ann.type)
    if (ann.notes && ann.notes.length > 0) detailParts.push(ann.notes[0])
    return {
      id: ann.id,
      name: ann.name || ann.type || 'Feature',
      start,
      end,
      wraps: fullCircle ? true : ann.wraps,
      row: rows[i] ?? 0,
      color: ann.color,
      direction: directionOf(ann),
      kind,
      detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
    }
  })
}

/**
 * Convert SeqEditor cut-site marks into clustered TrackMarkers using the shared cutsite clustering,
 * kit-number naming, and multiplicity colouring.
 */
export function cutsiteMarksToTrackMarkers(cutsites: readonly CutsiteMark[]): TrackMarker[] {
  return clusterCutsites([...cutsites]).map((cluster) => ({
    id: cluster.id,
    position: cluster.position,
    label: cluster.label,
    tooltip: cutsiteTitle(cluster),
    count: cluster.cuts,
    color: cutsiteColor(cluster.cuts),
  }))
}

/**
 * Compute CutsiteMarks for a specific enzyme subset on one construct (used by the Digest window
 * so its vector map displays only the enzymes of the active digest, never unrelated map filters).
 */
export function cutMarksForEnzymes(
  sequence: string,
  circular: boolean,
  enzymeNames: readonly string[],
  library: readonly Enzyme[],
): CutsiteMark[] {
  if (!sequence || enzymeNames.length === 0) return []
  // Resolve at most ONE enzyme entry per requested name (exact name first, alias fallback only when
  // no entry carries the name) so isoschizomers like Alw44I / ApaLI never double-count the same cut.
  const subset: Enzyme[] = []
  const seen = new Set<string>()
  for (const raw of enzymeNames) {
    const key = raw.trim().toLowerCase()
    if (!key) continue
    const own = library.find((e) => e.name.toLowerCase() === key)
    const entry = own ?? library.find((e) => (e.aliases ?? []).some((a) => a.toLowerCase() === key))
    if (!entry) continue
    const id = entry.name.toLowerCase()
    if (seen.has(id)) continue
    seen.add(id)
    subset.push(entry)
  }
  if (subset.length === 0) return []
  const byName = cutPositionsByEnzyme(sequence, circular, subset)
  const marks: CutsiteMark[] = []
  for (const [name, positions] of Object.entries(byName)) {
    positions.forEach((pos, idx) => {
      marks.push({ id: `${name.toLowerCase()}:${idx}`, name, position: pos, cuts: positions.length })
    })
  }
  marks.sort((a, b) => a.position - b.position)
  return marks
}
