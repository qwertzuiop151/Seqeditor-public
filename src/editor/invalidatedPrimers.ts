// Primer annotations that a base substitution has invalidated.
//
// Codon optimisation rewrites the nucleotides of a CDS while preserving the protein. Features keep
// their meaning (the CDS is still that CDS, and the edit is length-neutral so coordinates hold), but
// a PRIMER is a nucleotide-level object: the moment the bases under it change, the annotation claims
// an oligo anneals somewhere it no longer anneals. Those annotations have to go, or the construct
// carries silent lies (2026-07-25).
//
// Only primers that OVERLAP the rewritten stretch are affected, by decision. Primers elsewhere are
// untouched by the substitution and stay valid.
//
// Pure, so the overlap logic (including origin-spanning primers) is unit-testable.
import { clipToRange } from '../util/rangeGeometry'
import { isPrimerAnnotation } from '../map/annotations'

export interface AnnotationLike {
  id?: string
  name?: string
  start: number
  end: number
  type?: string
  kind?: string
}

export interface InvalidatedPrimers {
  /** ids in the `primers` bucket */
  primerIds: string[]
  /** ids in the `features` bucket (our own primers are typed PCR_primer and land there) */
  featureIds: string[]
  /** display names, for the confirmation and the toast */
  names: string[]
}

type Bucket = Record<string, AnnotationLike> | undefined

/**
 * Which primer annotations overlap the substituted range [start, end] (0-based inclusive).
 *
 * BOTH buckets are scanned on purpose: `primer_bind` parses into `.primers`, but `PCR_primer` — the
 * type WE write — parses into `.features`. Testing only one bucket silently spares exactly the
 * primers the user created themselves.
 */
export function findInvalidatedPrimers(
  features: Bucket,
  primers: Bucket,
  start: number,
  end: number,
  seqLen: number,
): InvalidatedPrimers {
  const out: InvalidatedPrimers = { primerIds: [], featureIds: [], names: [] }
  // `end < start` is a WRAPPED range, not a broken one — bailing out here meant a
  // substitution across the origin silently kept every primer over the rewritten bases, i.e. left
  // exactly the silent lies this module exists to remove. `clipToRange` handles the wrap itself.
  if (seqLen <= 0) return out

  const overlaps = (a: AnnotationLike) =>
    typeof a?.start === 'number' &&
    typeof a?.end === 'number' &&
    clipToRange(a.start, a.end, start, end, seqLen).length > 0

  for (const [id, a] of Object.entries(primers ?? {})) {
    if (!overlaps(a)) continue
    out.primerIds.push(id)
    out.names.push(a.name || '(unnamed primer)')
  }
  for (const [id, a] of Object.entries(features ?? {})) {
    // Only the primer-typed features; a CDS or promoter over the same stretch stays valid.
    if (!isPrimerAnnotation({ kind: a.kind ?? 'feature', type: a.type })) continue
    if (!overlaps(a)) continue
    out.featureIds.push(id)
    out.names.push(a.name || '(unnamed primer)')
  }
  return out
}

/** A bucket with the given ids removed (new object; untouched when nothing matches). */
export function withoutIds<T>(bucket: Record<string, T> | undefined, ids: string[]): Record<string, T> {
  const src = bucket ?? {}
  if (ids.length === 0) return src
  const next: Record<string, T> = {}
  const drop = new Set(ids)
  for (const [id, v] of Object.entries(src)) if (!drop.has(id)) next[id] = v
  return next
}
