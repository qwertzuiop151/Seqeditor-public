// Pure synchronization of a Slide map ConstructEntry with live OVE sequenceData edits:
// when features or primers are added, edited, renamed, or deleted in an open construct
// window, the Slide map updates immediately while preserving every existing feature's
// ticked state, custom slide label, colour class, and shape override by stable feature id.
import { defaultSelection, mapInputFromSequenceData, sliceMapInput, type MapFeature, type MapInput } from './linearMap'

export interface SyncableConstructEntry {
  input: MapInput
  region: { start: number; end: number; total: number } | null
  on: Set<number>
  labels: Record<number, string>
  klass: Record<number, string>
  shapes: Record<number, string>
}

function sameFeature(a: MapFeature, b: MapFeature): boolean {
  if (
    a.id !== b.id ||
    a.type !== b.type ||
    a.label !== b.label ||
    a.start !== b.start ||
    a.end !== b.end ||
    a.strand !== b.strand ||
    a.isPrimer !== b.isPrimer ||
    a.parts.length !== b.parts.length
  ) {
    return false
  }
  for (let i = 0; i < a.parts.length; i++) {
    if (
      a.parts[i].start !== b.parts[i].start ||
      a.parts[i].end !== b.parts[i].end ||
      a.parts[i].strand !== b.parts[i].strand
    ) {
      return false
    }
  }
  return true
}

function sameMapInput(a: MapInput, b: MapInput): boolean {
  if (a.length !== b.length || a.sequence !== b.sequence || a.features.length !== b.features.length) return false
  for (let i = 0; i < a.features.length; i++) {
    if (!sameFeature(a.features[i], b.features[i])) return false
  }
  return true
}

/**
 * Recompute `entry`'s MapInput from live OVE `sequenceData`, keeping user overrides
 * (ticked state, custom label, colour class, shape) keyed by stable feature `id`.
 * Returns `entry` unchanged when `liveSequenceData` is absent/empty (e.g. source tab closed),
 * when a region's source length changed incompatibly, or when nothing in `MapInput` changed.
 */
export function syncConstructEntry<T extends SyncableConstructEntry>(
  entry: T,
  liveSequenceData: Parameters<typeof mapInputFromSequenceData>[0] | null | undefined,
): T {
  if (!liveSequenceData?.sequence) return entry
  const full = mapInputFromSequenceData(liveSequenceData)
  if (!full.length) return entry

  let nextInput = full
  if (entry.region) {
    if (full.length !== entry.region.total || entry.region.start > full.length || entry.region.end > full.length) {
      return entry
    }
    nextInput = sliceMapInput(full, entry.region.start, entry.region.end)
  }

  if (sameMapInput(entry.input, nextInput)) return entry

  const oldById = new Map<string, MapFeature>()
  for (const f of entry.input.features) oldById.set(f.id, f)
  const nextDefaults = new Set(defaultSelection(nextInput))

  const nextOn = new Set<number>()
  const nextLabels: Record<number, string> = {}
  const nextKlass: Record<number, string> = {}
  const nextShapes: Record<number, string> = {}

  for (const f of nextInput.features) {
    const prev = oldById.get(f.id)
    if (prev) {
      if (entry.on.has(prev.index)) nextOn.add(f.index)
      if (entry.labels[prev.index] !== undefined) nextLabels[f.index] = entry.labels[prev.index]
      if (entry.klass[prev.index] !== undefined) nextKlass[f.index] = entry.klass[prev.index]
      if (entry.shapes[prev.index] !== undefined) nextShapes[f.index] = entry.shapes[prev.index]
    } else if (nextDefaults.has(f.index)) {
      nextOn.add(f.index)
    }
  }

  return {
    ...entry,
    input: nextInput,
    on: nextOn,
    labels: nextLabels,
    klass: nextKlass,
    shapes: nextShapes,
  }
}
