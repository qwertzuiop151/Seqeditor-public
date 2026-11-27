// WHERE A CUT IS, as one number in the construct's own coordinates (correctness review 11.11.2026).
//
// OVE's cut algorithm reports the top-strand snip of a site that cuts past the last base of a
// CIRCLE as the length itself: on pAGT10606 (3253 bp, circular) BsaI's forward site at 3246..3251
// cuts one base behind it, i.e. between the last base and the first, and comes back as 3253 where
// Bio.Restriction says 0. Both describe the same cut. But every consumer here compares the number
// plainly — "Enzymes cutting here" keeps `p >= start && p <= end`, the maps divide by the length —
// so a cut at `n` lies in NO selection (positions only go to n-1) and the Linear Map draws it at
// the far right instead of at the origin. `tools/goldengate/assemble.ts` had already met this and
// wrapped with its own `mod`; the one definition of that remainder is util/circular.ts now.
//
// Measured before it was built: over 40 circular constructs of the corpus and all
// 353 enzymes, 115 346 cuts, SIX sit outside 0..n-1 — all of them this one plasmid with BsaI and
// its isoschizomer Eco31I (the file is in the corpus three times). Rare, and it is a Type IIS site
// at an origin, which is exactly where the cloning modules read cut positions.
// Gate: dev/correctness-review/cut-position-out-of-range-census.mjs.
import { mod } from '../util/circular'

/**
 * A cut position brought into 0..seqLen-1. A negative one wraps too (a site at the start cutting
 * upstream of the origin), which is the same statement from the other side. seqLen <= 0 or a
 * non-finite position is returned untouched: there is nothing to wrap it into, and inventing a 0
 * would claim a cut at the origin.
 */
export function cutPositionIn(position: number, seqLen: number): number {
  if (!Number.isFinite(position) || seqLen <= 0) return position
  return mod(position, seqLen)
}

/**
 * The same for a list, keeping the order of the input (callers sort where they need to). A linear
 * molecule has no origin to wrap around, so nothing is wrapped there: OVE already omits a cut that
 * falls past the end of a linear sequence, and wrapping one would invent a cut at base 0.
 */
export function cutPositionsIn(positions: readonly number[], seqLen: number, circular: boolean): number[] {
  return circular ? positions.map((p) => cutPositionIn(p, seqLen)) : [...positions]
}
