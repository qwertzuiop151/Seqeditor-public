// Tiny pure numeric helpers shared app-wide. No React/DOM/store — safe to import
// from any layer (map geometry, designer model, seqview, enzymes) and unit-testable
// under vitest `environment: 'node'`.

/** Clamp x into [lo, hi]. */
export function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
