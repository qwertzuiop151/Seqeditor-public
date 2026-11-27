// BL-04 — feature appearance scheme (colors by type + strand, FILL-ONLY).
//
// Replicates SeqBuilder's default type/strand look for features that carry no
// color of their own (all `.sbd`-imported features — the binary has no
// recoverable per-feature color). Applied at load, BEFORE updateEditor, to the
// parsed sequenceData. FILL-ONLY: a feature that already has an explicit color
// (e.g. from a deliberately-colored GenBank/SnapGene file) is left untouched.
//
// The scheme sets `feature.color` / `primer.color` on OVE's editor data, so OVE
// renders it natively AND a later GenBank export carries the colors (the
// author's "export .sbd colors" wish, satisfied as a side effect). This is an
// intentional, user-approved appearance layer — not a silent annotation change
//: it only fills missing colors, never overwrites.
//
// Scope of THIS pass (per 2026-07-11 brainstorm): colors only, using OVE-native
// shapes. Custom shapes (primer bar+arrowhead, source thin line) are deferred.

import { asOveArray } from '../ove/collections'
import { isReverse } from '../map/annotations'

// Proposed palette — tweak the hexes here if the shades aren't right.
export const APPEARANCE_PALETTE = {
  primerForward: '#47B972', // green
  primerReverse: '#E4574C', // red
  cds: '#7FB2E5', // light blue
} as const

interface Annotation {
  type?: string
  color?: string
  strand?: number
  forward?: boolean
}

// Color for a FEATURE-bucket annotation (primers are handled separately as a
// whole bucket). Returns undefined for types with no rule yet ("rest later").
function featureColor(a: Annotation): string | undefined {
  const t = (a.type ?? '').toLowerCase()
  if (t.includes('primer')) return isReverse(a) ? APPEARANCE_PALETTE.primerReverse : APPEARANCE_PALETTE.primerForward
  if (t === 'cds') return APPEARANCE_PALETTE.cds
  return undefined
}

// Iterate a features/primers collection whether it's an array (parsed data,
// pre-updateEditor) or an id-keyed object (OVE's tidied editor state).
const items = (coll: unknown): Annotation[] => asOveArray<Annotation>(coll)

/**
 * Fill in type/strand colors on a sequenceData object, in place, for
 * annotations that have no color. Everything in the `primers` bucket is colored
 * by strand (green fwd / red rev); in `features`, CDS -> light blue. Returns the
 * same object for chaining.
 */
/**
 * The colour this app gives ONE annotation of the given bucket ('features' | 'primers'), or undefined where it has no rule. The OVE
 * fork's annotation dialog asks it when a save changes the type or the strand (vendor/ove, audit finding F3); it imports nothing from
 * src/, so it is reached through `window.__seqEditorAnnotationColor` (installAppearanceColorBridge, main.tsx).
 */
export function appColorFor(annotation: Annotation, bucket: string): string | undefined {
  const a: Annotation = { ...annotation, color: undefined }
  applyAppearanceScheme(bucket === 'primers' ? { primers: [a] } : { features: [a] })
  return a.color
}

export const ANNOTATION_COLOR_GLOBAL = '__seqEditorAnnotationColor'

export function installAppearanceColorBridge(): void {
  if (typeof window === 'undefined') return
  ;(window as unknown as Record<string, typeof appColorFor>)[ANNOTATION_COLOR_GLOBAL] = appColorFor
}

export function applyAppearanceScheme<T>(sequenceData: T): T {
  if (!sequenceData || typeof sequenceData !== 'object') return sequenceData
  const sd = sequenceData as { features?: unknown; primers?: unknown }

  for (const f of items(sd.features)) {
    if (f.color) continue // fill-only
    const c = featureColor(f)
    if (c) f.color = c
  }
  for (const p of items(sd.primers)) {
    if (p.color) continue // fill-only
    p.color = isReverse(p) ? APPEARANCE_PALETTE.primerReverse : APPEARANCE_PALETTE.primerForward
  }
  return sequenceData
}
