// BL-12 — pure A+T vs G+C counting over a base string (no OVE/store imports).
//
// Counts A/T (and U, for RNA) as "AT" and G/C as "GC", case-insensitive.
// Ambiguity codes (N, R, Y, ...) and gaps are counted as NEITHER, so GC% is over
// the unambiguous bases only — matches primer-design intent (GC content of the
// real bases). The caller extracts the selected bases (origin-wrap included) via
// rangeGeometry.selectedBases and hands the plain string here.
import { countBases } from '../util/dna'

export interface AtGcCounts {
  at: number
  gc: number
  /** GC fraction of unambiguous bases as a percentage, or null when none. */
  gcPercent: number | null
}

export function countAtGc(bases: string): AtGcCounts {
  // Counting lives in util/dna (`countBases`); this wrapper only picks the KNOWN-bases denominator
  // and the percentage shape the status bar renders.
  const { at, gc, known } = countBases(bases)
  return { at, gc, gcPercent: known > 0 ? (gc / known) * 100 : null }
}
