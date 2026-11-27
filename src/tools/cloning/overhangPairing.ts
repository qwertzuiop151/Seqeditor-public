// Which sticky ends can pair (pure). ONE rule for the design search (can two windows of a reaction be mistaken for one another)
// and for the simulation (which pairs of ends in the simulated tube can ligate), so the two cannot disagree.
//
// An overhang is written 5' to 3' on the strand that carries it. Two ends pair
//   full          same length, one is the reverse complement of the other;
//   one mismatch  same length (4 nt or more), exactly one position differs from the reverse complement (a 3-nt end with one mismatch
//                 holds 2 bp at most, and a quarter of all 3-nt ends would pair with a copy of themselves across their middle base);
//   shifted       different lengths: the reverse complement of the shorter one (3 nt or more) is a contiguous part of the longer
//                 one, so 3 of 4 nt pair and the rest of the longer end stays unpaired. This is the pairing of a 3-nt end
//                 (LguI, SapI) with a 4-nt end (BsaI) when both enzymes work in one tube.
// This models sequences only. How strongly a pairing holds and whether the ligase seals it are not modelled.
import { revComp } from '../../util/dna'
import { hamming } from './cloningMath'

export type PairKind = 'full' | 'one mismatch' | 'shifted'

/** The shortest overhang that can pair with a part of a longer one. */
export const MIN_SHIFTED = 3
/** The shortest overhang whose pairing with one mismatch is reported. */
export const MIN_MISMATCH_LENGTH = 4

/** How two overhangs (each 5' to 3' on the strand that carries it) can pair, or null. */
export function pairKind(p: string, q: string): PairKind | null {
  if (p.length === q.length) {
    const d = hamming(revComp(p), q)
    if (d === 0) return 'full'
    return d === 1 && p.length >= MIN_MISMATCH_LENGTH ? 'one mismatch' : null
  }
  const [s, l] = p.length < q.length ? [p, q] : [q, p]
  return s.length >= MIN_SHIFTED && l.includes(revComp(s)) ? 'shifted' : null
}

/**
 * Two windows (written on the top strand) of one reaction clash when an end of the one can pair with an end of the other, whichever way
 * round either piece goes in. Equal lengths: they must differ from each other and from each other's reverse complement at `distance`
 * positions. Different lengths: no end of the shorter may pair on the longer.
 */
export function windowsClash(a: string, b: string, distance: number): boolean {
  if (a.length === b.length) return hamming(a, b) < distance || hamming(a, revComp(b)) < distance
  return pairKind(a, b) !== null || pairKind(a, revComp(b)) !== null
}

/** The sentence part for a pairing that is not the designed one: "3 of 4 nt" for a shifted pair, "one mismatch" for a near miss. */
export function describePair(kind: PairKind, p: string, q: string): string {
  if (kind === 'shifted') return `${Math.min(p.length, q.length)} of ${Math.max(p.length, q.length)} nt`
  return kind === 'one mismatch' ? 'one mismatch' : 'full'
}
