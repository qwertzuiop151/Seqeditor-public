// Single hardcoded source of truth for nucleotide colours.
//
// Every chromatogram, legend and base label must read its colour from here, so a given base
// always renders in the same colour in every trace and every view. Follows the standard
// Sanger/ABI convention: A green, C blue, G black-grey, T red.
//
// NOTE: these are keyed by BASE, never by AB1 channel index. The DATA9-12 channel order is
// file-specific (FWO_ tag) and is resolved to base names in the backend (`parse_ab1`); by the
// time a trace reaches the UI, `trace.A` is always the A channel.

export const BASE_COLORS = {
  A: '#22c55e',
  T: '#ef4444',
  G: '#94a3b8',
  C: '#3b82f6',
} as const

export type Base = keyof typeof BASE_COLORS

// Ambiguity codes (N, R, Y, ...) get their own colour — never fall back to a real base's
// colour, or an N is indistinguishable from a G.
export const AMBIGUOUS_BASE_COLOR = '#7c3aed'

export const BASES: Base[] = ['A', 'T', 'G', 'C']

export function baseColor(base: string): string {
  return BASE_COLORS[base as Base] ?? AMBIGUOUS_BASE_COLOR
}

// Reverse-complemented reads display the complement of the forward trace, so the curve drawn
// in base X's colour must be read from the complementary channel.
export const COMPLEMENT = { A: 'T', T: 'A', G: 'C', C: 'G' } as const
