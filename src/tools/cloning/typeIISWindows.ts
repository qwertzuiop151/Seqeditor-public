// The overhang windows of a Type IIS junction: every window of k bases near the junction that can be read, screened (no palindrome, no run of three, 1 to k-1 G/C) and ranked, with its two
// primers designed (a window that leaves a primer without an annealing part is no candidate), and the choice of one window per junction such that no two overhangs of a tube can be mistaken
// for one another and no two windows overlap.
import { hasRun3, isPalindrome } from './cloningMath'
import { circSlice, mod } from '../../util/circular'
import { gcCount } from '../../util/dna'
import { windowsClash } from './overhangPairing'
import type { Tpl } from './primerDesign'
import type { EnzymeGeometry } from './enzymeGeometry'
import { forwardPrimer, reversePrimer, type Molecule, type PrimerDesign } from './typeIISPrimers'
import type { CloningRules } from './cloningTypes'

export interface WindowCandidate {
  /** Global 0-based start of the k-base window. */
  start: number
  seq: string
  gc: number
  score: number
  /** The enzyme whose overhang this window is (one tube can hold several; each junction is cut by one of them). */
  geo: EnzymeGeometry
  /** The forward primer of the molecule after the junction and the reverse primer of the one before it. */
  forward: PrimerDesign
  reverse: PrimerDesign
  /** Where the window lies relative to the junction: "last 4 bases of Left", "first base of Right and last 3 of Left" ... */
  where: string
  /** One of its primers has a second binding site on the template (see primerDesign relaxedTo). */
  relaxed: boolean
}

function describeWindow(start: number, k: number, junction: number, n: number, left: string, right: string): string {
  const relStart = mod(start - junction + Math.floor(n / 2), n) - Math.floor(n / 2) // negative: before the junction
  const before = Math.max(0, Math.min(k, -relStart))
  const after = k - before
  if (relStart + k < 0) return `${k} bases ${-relStart - k} nt before the end of ${left}`
  if (before === k) return `last ${k} bases of ${left}`
  if (after === k) return relStart === 0 ? `first ${k} bases of ${right}` : `${k} bases ${relStart} nt into ${right}`
  return `last ${before} base${before === 1 ? '' : 's'} of ${left} and first ${after} of ${right}`
}

/** Why a window was rejected before its primers were tried, or null. */
export function windowProblem(seq: string, k: number): string | null {
  if (isPalindrome(seq)) return 'palindromic'
  if (hasRun3(seq)) return 'a run of three identical bases'
  const gc = gcCount(seq)
  if (gc < 1 || gc > k - 1) return `${gc} of ${k} G/C`
  return null
}

/**
 * What a window across the junction costs in the ranking: more than any G/C deviation a usable window can have (at most 3 for overhangs of up to
 * 5 nt, where the limit is 1 to k-1 G/C), less than a window whose primers need a relaxed binding site (50).
 */
const STRADDLE_PENALTY = 6

export interface CandidateSet {
  candidates: WindowCandidate[]
  /** How many windows fell out, by reason (for the failure report). */
  rejected: Record<string, number>
}

export function junctionCandidates(
  target: string,
  left: Molecule,
  leftTemplate: string | Tpl,
  right: Molecule,
  rightTemplate: string | Tpl,
  geo: EnzymeGeometry,
  rules: CloningRules,
  /** The overhang the user chose for this junction: only windows that read exactly this are candidates. */
  pin?: string,
  /** Recognition sites of the other enzymes in the same tube: a tail that forms one of them is no candidate. */
  alsoAvoid: readonly string[] = [],
): CandidateSet {
  const n = target.length
  const k = geo.overhangLen
  const junction = mod(right.start, n)
  const rejected: Record<string, number> = {}
  const note = (r: string) => (rejected[r] = (rejected[r] ?? 0) + 1)
  const out: WindowCandidate[] = []
  // the target is read as upper-case bases, and so is a chosen overhang: its case says nothing (a pin written "tacc" is TACC)
  const wanted = pin?.toUpperCase()
  for (let d = -(k + rules.overhangReach); d <= rules.overhangReach; d++) {
    const start = mod(junction + d, n)
    const seq = circSlice(target, start, k)
    if (wanted && seq !== wanted) continue
    const bad = wanted ? null : windowProblem(seq, k)
    if (bad) {
      note(bad)
      continue
    }
    const fwd = forwardPrimer(target, right, rightTemplate, start, geo, rules, '', null, alsoAvoid)
    if (!fwd.ok) {
      note(`${right.name} primer: ${fwd.reason}`)
      continue
    }
    const rev = reversePrimer(target, left, leftTemplate, start, k, geo, rules, '', null, alsoAvoid)
    if (!rev.ok) {
      note(`${left.name} primer: ${rev.reason}`)
      continue
    }
    const gc = gcCount(seq)
    // best: the whole overhang inside ONE part (one primer carries all of it, as one primer carries a whole Gibson overlap), 2 of 4 G/C, close to
    // the junction, little native sequence carried in the tails. A window across the junction (some bases of each part) is the last choice among
    // the usable ones: it ranks behind every window that lies in one part, whatever its G/C.
    const relaxed = !!(fwd.primer.relaxedTo || rev.primer.relaxedTo || fwd.primer.notes?.length || rev.primer.notes?.length)
    const before = Math.max(0, Math.min(k, -d))
    const straddles = before > 0 && before < k
    const score = Math.abs(gc - k / 2) * 2 + Math.abs(d + k / 2) * 0.1 + (fwd.primer.tail.length + rev.primer.tail.length) * 0.02 + (straddles ? STRADDLE_PENALTY : 0) + (relaxed ? 50 : 0)
    out.push({ start, seq, gc, score, geo, forward: fwd.primer, reverse: rev.primer, where: describeWindow(start, k, junction, n, left.name, right.name), relaxed })
  }
  out.sort((a, b) => a.score - b.score)
  return { candidates: out, rejected }
}

/**
 * Two overhangs of one reaction that cannot be mistaken for one another: of equal length they are distinct and neither is the reverse
 * complement of the other at `distance` positions; of different lengths (two enzymes in one tube) no end of the shorter pairs on the longer.
 */
export function overhangsCompatible(a: string, b: string, distance: number): boolean {
  return !windowsClash(a, b, distance)
}

const windowsOverlap = (a: WindowCandidate, b: WindowCandidate, n: number) => mod(a.start - b.start, n) < b.seq.length || mod(b.start - a.start, n) < a.seq.length

/**
 * One candidate per junction such that every two overhangs are compatible and no two windows overlap; the lowest-scoring set
 * that exists (depth-first over the candidate lists, which are sorted best first). null when none exists.
 */
export function chooseWindows(sets: CandidateSet[], n: number, rules: CloningRules): WindowCandidate[] | null {
  const chosen: WindowCandidate[] = []
  let budget = 200_000
  const walk = (i: number): boolean => {
    if (i === sets.length) return true
    for (const c of sets[i].candidates) {
      if (--budget < 0) return false
      if (chosen.some((o) => !overhangsCompatible(o.seq, c.seq, rules.overhangDistance) || windowsOverlap(o, c, n))) continue
      chosen.push(c)
      if (walk(i + 1)) return true
      chosen.pop()
    }
    return false
  }
  return walk(0) ? chosen.slice() : null
}
