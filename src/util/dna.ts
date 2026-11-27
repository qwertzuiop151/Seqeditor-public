// The ONE reverse-complement + base-cleaning layer.
//
// Before this, reverse complement was implemented six times and the copies DISAGREED (2026-07-25
// review §15.1): three primer-path copies mapped every non-ACGT base to `N`, one passed it through,
// and only `librarySearch`'s had the full IUPAC table. Worse, the primer path's `normalize()`
// DELETED a degenerate base instead of rejecting it — so an 11 nt oligo carrying an `R` became a
// 10 nt oligo, matched somewhere it does not bind, and was reported as a FULL-LENGTH hit.
//
// The two concerns are now separate, which is what fixes it:
//   cleanBases  — strips the junk an oligo table really carries (whitespace, digits, "5'-…-3'",
//                 commas) and NOTHING else. Letters survive, so nothing silently changes length.
//   isPureAcgt / degenerateBasesIn — ask explicitly whether what is left is an unambiguous
//                 sequence. Callers that can only do exact matching refuse (and SAY so) rather
//                 than mangling the input.
import { IUPAC_COMPLEMENT } from './iupac'

export { IUPAC_COMPLEMENT }

/**
 * Reverse complement, IUPAC-aware (R↔Y, S, W, K↔M, B↔V, D↔H, N). Characters outside the alphabet
 * are passed through unchanged rather than becoming `N`: turning an unknown symbol into a
 * confident `N` is a claim about the molecule that the input did not make.
 */
export function revComp(seq: string): string {
  let out = ''
  for (let i = seq.length - 1; i >= 0; i--) {
    const c = seq[i].toUpperCase()
    out += IUPAC_COMPLEMENT[c] ?? c
  }
  return out
}

/**
 * Normalise a sequence cell to bare uppercase bases: uppercase, RNA→DNA, and drop everything that
 * is NOT a letter (whitespace, digits, punctuation — the "5'-ACGT-3'" / "ACG TAC" / "12 ACGT"
 * shapes oligo tables carry).
 *
 * It deliberately does NOT drop letters. Dropping an unrecognised LETTER is what silently shortened
 * degenerate oligos; whether a non-ACGT letter is acceptable is the caller's decision, made with
 * `isPureAcgt` / `degenerateBasesIn` — not something to paper over here.
 */
export function cleanBases(s: string): string {
  return s.toUpperCase().replace(/U/g, 'T').replace(/[^A-Z]/g, '')
}

const ACGT = /^[ACGT]*$/

/** True when every base is unambiguous — the precondition for exact (indexOf) matching. */
export function isPureAcgt(s: string): boolean {
  return ACGT.test(s)
}

/** The distinct non-ACGT letters present, in first-seen order (for an honest error message). */
export function degenerateBasesIn(s: string): string[] {
  const out: string[] = []
  for (const c of s) if (!/[ACGT]/.test(c) && !out.includes(c)) out.push(c)
  return out
}

/** A+T / G+C tally over a base string, case-insensitive, `U` counted with `T`. */
export interface BaseCounts {
  at: number
  gc: number
  /** A+T+G+C — the bases whose pairing is known. Excludes N, R, Y, …, gaps and any non-letter. */
  known: number
  /** Every character handed in, including ambiguity codes and gaps. */
  total: number
}

/**
 * The ONE place GC is counted. Two questions were being answered by seven functions, and the two
 * answers are 8 percentage points apart on a real sequence: `GGCCAATTNNNNAATT` reads 33.3 % in the
 * selection status bar and the GC profile (which divide by the KNOWN bases) and 25.0 % in the codon
 * and silent-mutation windows (which divide by the FULL length). Both are defensible — a
 * measurement should report GC of the bases that were actually read, while a design constraint is
 * about the molecule you are specifying, ambiguity included — so this does not pick a winner. It
 * returns both denominators and makes each caller state which one it means, instead of the choice
 * being an accident of which copy someone reached for.
 *
 * `total` also removes a trap that was one call away: `randomSequence.gcPercentOf` compared against
 * uppercase 'G'/'C' without folding case, so it returned 0 % for a lowercase sequence — and the
 * GenBank files on this machine are lowercase. It was safe only because its input came from the
 * generator, which emits uppercase. Counting here is case-insensitive for everyone.
 */
export function countBases(seq: string): BaseCounts {
  let at = 0
  let gc = 0
  for (let i = 0; i < seq.length; i++) {
    // Lowercase the ASCII letter cheaply (bit 0x20); non-letters just miss both tests below.
    const c = seq.charCodeAt(i) | 0x20
    if (c === 97 /* a */ || c === 116 /* t */ || c === 117 /* u */) at++
    else if (c === 103 /* g */ || c === 99 /* c */) gc++
  }
  return { at, gc, known: at + gc, total: seq.length }
}

/** The number of G and C in a string (`countBases(seq).gc`): case-insensitive, the ONE count that the planners, the codon constraints and the silent-mutation GC target share. */
export const gcCount = (seq: string): number => countBases(seq).gc

/** The start index of every occurrence of `needle` in `hay`, overlapping ones included; none for an empty needle (it would match at every index and never end). */
export function indicesOf(hay: string, needle: string): number[] {
  const out: number[] = []
  if (!needle) return out
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) out.push(i)
  return out
}

/**
 * GC fraction 0..1 over the bases whose pairing is KNOWN — ambiguity codes leave the denominator
 * rather than counting against GC. `null` when the stretch holds nothing scorable at all, which is
 * a different statement from 0 % and must not be flattened into one.
 */
export function gcFractionOfKnown(seq: string): number | null {
  const { gc, known } = countBases(seq)
  return known === 0 ? null : gc / known
}

/**
 * GC fraction 0..1 over the FULL length — an ambiguity code counts as not-GC. This is the
 * denominator a design target means ("make this 1200 bp stretch 55 % GC"). Empty input gives 0,
 * matching every caller that used to compute it inline.
 */
export function gcFractionOfLength(seq: string): number {
  const { gc, total } = countBases(seq)
  return total === 0 ? 0 : gc / total
}
