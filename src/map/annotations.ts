// BL-11 — normalize OVE sequenceData features/primers into a flat annotation
// list for the custom plasmid map, resolving each one's fill color.
//
// Color policy — SINGLE SOURCE, identical to OVE's native Sequence Map so all
// three views agree. The strand-based primer (green fwd / red rev)
// and CDS colors are stamped into the DATA once, at load, by appearance.ts; the
// map never re-derives them. Resolution here is EXACTLY OVE's formula
// (index.es.js filteredFeaturesSelector / PointedAnnotation:
//   annotation.color || featureColors[annotation.type] || "#BBBBBB")
// so an explicit/stamped color wins, else OVE's own feature-type palette, else a
// neutral grey — matching the Sequence Map pixel-for-pixel.
// Pure module: no redux/store/CSS imports, so it is unit-testable in node.
// featureColors is a plain object from sequence-utils (node-safe, no OVE bundle).
import { featureColors } from '@teselagen/sequence-utils'
import { asOveArray } from '../ove/collections'
import { directionalityOf, type Directionality } from './directionality'

const TYPE_COLORS = featureColors as Record<string, string>

export type AnnotationKind = 'feature' | 'primer'

export interface MapAnnotation {
  id: string
  name: string
  type: string
  kind: AnnotationKind
  start: number // 0-based INCLUSIVE (OVE convention)
  end: number // 0-based INCLUSIVE
  forward: boolean // strand: true = fwd (+), false = reverse (-)
  color: string
  wraps: boolean // true when the annotation crosses the origin (end < start)
  notes?: string[] // flattened /note qualifiers (descriptions), for the tooltip
  /** issue #88 — one arrowhead, two, or none. Derived ONCE here from the feature's own qualifiers
   *  so all three views draw the same thing; MapAnnotation.notes is only the
   *  flattened display text and cannot answer it. */
  directionality: Directionality
}

// Ultimate fallback for a feature whose type is not in OVE's palette and that
// carries no explicit color — the same value OVE's own renderer falls back to.
export const DEFAULT_FEATURE_COLOR = '#BBBBBB'

interface RawAnnotation {
  id?: string
  name?: string
  type?: string
  start?: number
  end?: number
  strand?: number
  forward?: boolean
  color?: string
  notes?: Record<string, unknown>
}

// Flatten ALL GenBank qualifiers (gene / product / codon_start / label / note /
// translation …) into readable "key = value" lines for the shared tooltip — not
// just /note. Long values (e.g. /translation) are truncated for the hover; the
// underlying feature keeps the full value for export. A qualifier that merely
// duplicates the display name is dropped.
const NOTE_MAX = 60
function notesOf(raw: RawAnnotation, name?: string): string[] {
  const notes = raw.notes
  if (!notes || typeof notes !== 'object') return []
  const lines: string[] = []
  for (const [key, val] of Object.entries(notes)) {
    const values = Array.isArray(val) ? val : [val]
    for (const v of values) {
      if (typeof v !== 'string' || !v || v === name) continue
      const shown = v.length > NOTE_MAX ? `${v.slice(0, NOTE_MAX)}… (${v.length} chars)` : v
      lines.push(`${key} = ${shown}`)
    }
  }
  return lines
}

// OVE marks reverse-strand annotations with strand === -1; some parsed shapes
// carry `forward: false` instead. Matches src/editor/appearance.ts.isReverse.
export function isReverse(a: { strand?: number; forward?: boolean }): boolean {
  return a.strand === -1 || a.forward === false
}

/**
 * Is this annotation a PRIMER? Not answerable from `kind` alone: genbankToJson buckets
 * `primer_bind` into `sequenceData.primers` (kind 'primer') but `PCR_primer` — the type WE write
 * and the one SeqBuilder uses — into `sequenceData.features`, where it arrives as kind 'feature'.
 * Anything that filters primers in or out must ask BOTH questions or it silently misses the primers
 * the user actually made (that is exactly how they leaked into the GC profile's feature track).
 */
export function isPrimerAnnotation(a: { kind?: string; type?: string }): boolean {
  return a.kind === 'primer' || /primer/i.test(String(a.type ?? ''))
}

export function resolveColor(a: RawAnnotation): string {
  // Stamped/explicit color wins (appearance.ts is the single source of the
  // strand-based primer + CDS scheme); else OVE's feature-type palette; else the
  // neutral fallback. Exact type key (OVE does not lower-case it either).
  if (a.color) return a.color
  return (a.type && TYPE_COLORS[a.type]) || DEFAULT_FEATURE_COLOR
}

// Accept OVE's id-keyed object form OR a plain array (parsed, pre-updateEditor).
const collect = (coll: unknown): RawAnnotation[] => asOveArray<RawAnnotation>(coll)

/**
 * Flatten a sequenceData object's `features` + `primers` buckets into one
 * MapAnnotation[] (all on a single conceptual lane — the stacker rows them).
 */
/** Build one MapAnnotation from a raw feature/primer record (shared by the map
 *  normalizer AND the Sequence-Map hover tooltip, so both show identical data). */
export function toMapAnnotation(raw: RawAnnotation, kind: AnnotationKind, idx = 0): MapAnnotation {
  const start = raw.start ?? 0
  const end = raw.end ?? start
  const name = raw.name ?? ''
  return {
    id: raw.id ?? `${kind}-${idx}`,
    name,
    type: raw.type ?? kind,
    kind,
    start,
    end,
    forward: !isReverse(raw),
    color: resolveColor(raw),
    wraps: end < start,
    notes: notesOf(raw, name),
    directionality: directionalityOf(raw),
  }
}

export function normalizeAnnotations(sequenceData: unknown): MapAnnotation[] {
  const sd = (sequenceData ?? {}) as { features?: unknown; primers?: unknown }
  const out: MapAnnotation[] = []
  collect(sd.features).forEach((f, i) => out.push(toMapAnnotation(f, 'feature', i)))
  collect(sd.primers).forEach((p, i) => out.push(toMapAnnotation(p, 'primer', i)))
  return out
}

/** The subset of OVE's annotationVisibility slice the map filter consults. */
export interface AnnotationVisibility {
  /** The TRACK switches of the display options (editor/viewTracks.ts): false = the whole track is off. */
  features?: boolean
  primers?: boolean
  cutsites?: boolean
  featureIndividualToHide?: Record<string, boolean>
  featureTypesToHide?: Record<string, boolean>
  primerIndividualToHide?: Record<string, boolean>
}

/**
 * Is a track of the display options on? Only an explicit `false` switches it off: a slice that does
 * not state the track (an editor that never touched the switch) shows it, as OVE does.
 */
export function trackIsOn(visibility: AnnotationVisibility | undefined, track: 'features' | 'primers' | 'cutsites'): boolean {
  return visibility?.[track] !== false
}

/**
 * Drop annotations OVE would hide, so the custom Circular + Linear maps show
 * what OVE's native Sequence Map shows (single source of visibility
 * truth — no drift). Mirrors OVE's filteredFeaturesSelector: a feature is hidden
 * when hidden individually (by id) OR its whole type is hidden; a primer when
 * hidden individually. A missing/empty visibility set hides nothing.
 *
 * THE TRACK SWITCHES COUNT TOO (whole-app review 22.11.2026). Display options > Features / Primers
 * write `annotationVisibility.features` / `.primers` = false; the Sequence Map then drops the whole
 * track, and until this was added the Circular and Linear maps went on drawing it under an unticked
 * box. Cut sites take the same switch in `useCutsites`.
 *
 * KNOWN AND ACCEPTED DIVERGENCE (measured against bundle 0.8.42, 2026-08-26): OVE's selector has a
 * THIRD rule this does not implement -- `hideAnnByLengthFilter`, driven by `featureLengthsToHide` /
 * `primerLengthsToHide` (default `{enabled:false, min:0, max:800}`). It is reachable in the shipped
 * app through View > Features > "Filter By Length", and switching it on hides annotations in the
 * Sequence Map while the Circular and Linear maps keep drawing them. The filter was ruled
 * irrelevant on 2026-08-26, so the divergence stays -- but it is stated here rather than left as the
 * word "EXACTLY", which is what this comment used to say and what made the maps look provably in
 * sync when they are not. Anyone reinstating that word has to add the length rule first.
 */
export function applyVisibility(
  anns: MapAnnotation[],
  visibility?: AnnotationVisibility,
): MapAnnotation[] {
  if (!visibility) return anns
  const featById = visibility.featureIndividualToHide ?? {}
  const featByType = visibility.featureTypesToHide ?? {}
  const primerById = visibility.primerIndividualToHide ?? {}
  const featuresOn = trackIsOn(visibility, 'features')
  const primersOn = trackIsOn(visibility, 'primers')
  return anns.filter((a) => {
    if (a.kind === 'primer') return primersOn && !primerById[a.id]
    return featuresOn && !featById[a.id] && !featByType[a.type]
  })
}
