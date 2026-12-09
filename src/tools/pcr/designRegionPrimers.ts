// New primers whose product is EXACTLY the selected region (issue #208, the Design part of the PCR window). The 5' end of the forward primer is the
// region's first base, the 5' end of the reverse primer pairs with its last base; both grow INTO the region (their 3' ends move inward) until the lab's
// primer rules hold. Those are the rules of Custom cloning, by the same code: `forwardAnnealing` / `reverseAnnealing` of cloning/primerDesign.ts with
// `DEFAULT_RULES` (shortest annealing part, G/C of the annealing part, G/C of the last five nt, a 3' end unique on the WHOLE construct, longest oligo).
// As there, a first pass takes the rules as stops; where no length passes them, a second pass takes the candidate that misses them least and says
// which rule it misses (`notes`): a primer is labelled, not refused.
//
// An oligo of the tables that IS such a primer (its whole sequence anneals from the region's edge inward, at least MIN_EXISTING_ANCHOR nt) is used as it
// is, under its own name, like an existing oligo in Custom cloning: an oligo that exists is measured, not judged.
//
// The pair is handed on as a RegionPair (`pairOfDesign`), so the Sequence View and the PCR check of a suggested pair show it unchanged. Pure; no React.
import { cleanBases, degenerateBasesIn, isPureAcgt, revComp } from '../../util/dna'
import { forwardAnnealing, reverseAnnealing, tplSlice, type AnnealingChoice, type Tpl } from '../cloning/primerDesign'
import { DEFAULT_RULES, type CloningRules } from '../cloning/cloningTypes'
import { MIN_EXISTING_ANCHOR } from '../cloning/existingOligos'
import { primerTm } from '../../seqview/primerTm'
import type { RegionOligo, RegionPair } from './primersForRegion'
import { mod } from '../../util/circular'
import { gcCount } from '../../util/dna'
import { rangeLength } from '../../util/rangeGeometry'

export interface DesignedRegionPrimer {
  direction: 'forward' | 'reverse'
  /** 5' to 3'; every base anneals (no tail). */
  sequence: string
  /** The name of the oligo of the tables that is this primer; absent for a new one. */
  existingName?: string
  annealingGc: number
  clampGc: number
  tm: number | null
  /** The 3' end matches a second site of the construct over more than the strict limit: the longest shared stretch tolerated (as in Custom cloning). */
  relaxedTo?: number
  /** The G/C rules this primer misses, in words (second pass only). */
  notes?: string[]
}

type RegionPrimerDesign =
  | { ok: true; forward: DesignedRegionPrimer; reverse: DesignedRegionPrimer; /** Product size = region size (bp). */ length: number }
  | { ok: false; reason: string }

const asDesigned = (direction: 'forward' | 'reverse', c: AnnealingChoice): DesignedRegionPrimer => ({
  direction,
  sequence: c.annealing,
  annealingGc: c.annealingGc,
  clampGc: c.clampGc,
  tm: c.tm,
  relaxedTo: c.relaxedTo,
  notes: c.notes && c.notes.length ? c.notes : undefined,
})

/** The shortest region two primers can be designed for: two shortest annealing parts. */
export const minDesignRegion = (rules: CloningRules = DEFAULT_RULES): number => 2 * rules.minAnnealLen

/**
 * The shortest oligo of the tables that anneals over its whole length from the region's edge inward (forward: the first bases of the region; reverse:
 * the reverse complement of its last bases), or null. Oligos shorter than MIN_EXISTING_ANCHOR (the length Custom cloning accepts an existing oligo
 * from), longer than `maxLen` (the region at most), or with an ambiguous base are not considered. The oligo is measured (G/C, Tm), not judged against the rules.
 */
export function existingEdgeOligo(tpl: Tpl, direction: 'forward' | 'reverse', oligos: readonly RegionOligo[], maxLen = tpl.length): DesignedRegionPrimer | null {
  let best: DesignedRegionPrimer | null = null
  for (const o of oligos) {
    const s = cleanBases(o.sequence)
    if (s.length < MIN_EXISTING_ANCHOR || s.length > Math.min(maxLen, tpl.length) || !isPureAcgt(s)) continue
    if (best && best.sequence.length <= s.length) continue
    // forward: the oligo as written is the first s.length bases of the region; reverse: it is the reverse complement of the last s.length bases
    const bases = tplSlice(tpl, direction === 'forward' ? 0 : tpl.length - s.length, s.length)
    if (bases === null || (direction === 'forward' ? bases : revComp(bases)) !== s) continue
    best = { direction, sequence: s, existingName: o.name, annealingGc: gcCount(s), clampGc: gcCount(s.slice(-5)), tm: primerTm(s) }
  }
  return best
}

/**
 * The ambiguity codes among the first `minAnnealLen` bases from the region's edge, or [] when there are none. Every candidate annealing part holds those bases, so
 * one of them in the way leaves no candidate: a primer with an ambiguity code has no binding site, which the uniqueness rule reads as "its 3' end is not unique",
 * the reason the window used to give (review findings pcr1-12 / pcr2-12). Here the cause is named.
 */
function ambiguousAtEdge(tpl: Tpl, direction: 'forward' | 'reverse', minAnnealLen: number): string[] {
  const n = Math.min(minAnnealLen, tpl.length)
  const edge = tplSlice(tpl, direction === 'forward' ? 0 : tpl.length - n, n)
  return edge === null ? [] : degenerateBasesIn(edge)
}

/**
 * One primer at the region's edge: the strict pass, then the pass that takes the candidate missing the G/C rules least, then, where no candidate has a unique 3' end (the selection lies in a repeat of the
 * construct), the best candidate with the number of sites its 3' end matches (issues #243 and #240). A string is the reason no length passes.
 */
function designOneEnd(tpl: Tpl, direction: 'forward' | 'reverse', rules: CloningRules): DesignedRegionPrimer | string {
  const anneal = (r: CloningRules) => (direction === 'forward' ? forwardAnnealing(tpl, 0, 0, r) : reverseAnnealing(tpl, tpl.length, 0, r))
  const strict = anneal(rules)
  if (strict.ok) return asDesigned(direction, strict.choice)
  const loose = anneal({ ...rules, allowRuleMisses: true })
  if (loose.ok) return asDesigned(direction, loose.choice)
  const shared = anneal({ ...rules, allowRuleMisses: true, allowSharedEnds: true })
  if (shared.ok) return asDesigned(direction, shared.choice)
  const ambiguous = ambiguousAtEdge(tpl, direction, rules.minAnnealLen)
  return ambiguous.length ? `an ambiguous base (${ambiguous.join(', ')}) lies in the ${direction === 'forward' ? 'first' : 'last'} ${rules.minAnnealLen} nt of the selection` : shared.reason
}

/**
 * Primers for the region: forward from its first base, reverse from its last base. `region` is 0-based inclusive; start > end spans the origin of a
 * circular construct. An oligo of `oligos` that already is such a primer is reused under its own name; the other end is designed.
 */
export function designRegionPrimers(
  sequence: string,
  circular: boolean,
  region: { start: number; end: number },
  oligos: readonly RegionOligo[] = [],
  rules: CloningRules = DEFAULT_RULES,
): RegionPrimerDesign {
  const seq = cleanBases(sequence)
  const N = seq.length
  if (N === 0) return { ok: false, reason: 'The construct contains no sequence.' }
  if (region.start < 0 || region.end < 0 || region.start >= N || region.end >= N) return { ok: false, reason: 'The selection lies outside the construct.' }
  if (region.start > region.end && !circular) return { ok: false, reason: 'A linear construct has no origin: the selection cannot span it.' }
  // the region lies inside the construct (checked above), so the size is the plain length of the range, across the origin when start > end
  const size = rangeLength(region.start, region.end, N)
  if (size < minDesignRegion(rules)) return { ok: false, reason: `The selection is ${size} nt; the shortest selection two primers can be designed for is ${minDesignRegion(rules)} nt.` }

  // The template is the region itself, read on the construct: an annealing part may only be taken from inside the region, but its 3' end must be
  // unique on the WHOLE construct (siteCount in chooseAnnealing looks at `seq`), so a primer never also primes elsewhere.
  const tpl: Tpl = { seq, circular, offset: region.start, length: size }
  // An oligo of the tables that already is the edge primer is used as it is; `maxLen` is the room the other primer leaves.
  const end = (t: Tpl, direction: 'forward' | 'reverse', maxLen?: number) => existingEdgeOligo(t, direction, oligos, maxLen) ?? designOneEnd(t, direction, rules)
  const f = end(tpl, 'forward')
  if (typeof f === 'string') return { ok: false, reason: `No forward primer at the start of the selection: ${f}.` }
  const r = end(tpl, 'reverse')
  if (typeof r === 'string') return { ok: false, reason: `No reverse primer at the end of the selection: ${r}.` }
  const fits = (a: DesignedRegionPrimer, b: DesignedRegionPrimer) => a.sequence.length + b.sequence.length <= size
  if (fits(f, r)) return { ok: true, forward: f, reverse: r, length: size }
  // The two primers must not overlap: with their 3' ends crossed the PCR makes no product (inSilicoPcr), so a pair whose lengths add up to more than the selection is no design.
  // The first end keeps what the rules need, the second takes only the room that is left; where that fails the order is turned.
  const rBounded = end({ ...tpl, lo: f.sequence.length }, 'reverse', size - f.sequence.length)
  if (typeof rBounded !== 'string' && fits(f, rBounded)) return { ok: true, forward: f, reverse: rBounded, length: size }
  const fBounded = end({ ...tpl, hi: size - r.sequence.length }, 'forward', size - r.sequence.length)
  if (typeof fBounded !== 'string' && fits(fBounded, r)) return { ok: true, forward: fBounded, reverse: r, length: size }
  return { ok: false, reason: `The primers at the two ends of the selection (${size} nt) cannot satisfy the primer rules without overlapping.` }
}

/**
 * What a primer misses or tolerates, in words, for the window to show (a primer is labelled, never hidden or refused, a project rule): the G/C rules it misses, and a
 * 3' end that matches a second site of the construct over more than the strict limit.
 */
export function designNotes(p: DesignedRegionPrimer, rules: CloningRules = DEFAULT_RULES): string[] {
  return [...(p.notes ?? []), ...(p.relaxedTo ? [`its 3′ end matches a second site of the construct over more than ${rules.maxOffTargetRun} nt (up to ${p.relaxedTo} nt)`] : [])]
}

/**
 * The designed pair as the pair the rest of the PCR window works with (Sequence View of the product, PCR check, Open in Manual): the forward primer
 * anneals from the region's first base, the reverse primer ends on its last base, both over their whole length. A new primer is named `fwdName` /
 * `revName`; an existing oligo keeps its own name.
 */
export function pairOfDesign(
  d: Extract<RegionPrimerDesign, { ok: true }>,
  region: { start: number; end: number },
  templateLength: number,
  fwdName: string,
  revName: string,
): RegionPair {
  const N = templateLength
  const lf = d.forward.sequence.length
  const lr = d.reverse.sequence.length
  return {
    fwd: { names: [d.forward.existingName ?? fwdName], sequence: d.forward.sequence },
    rev: { names: [d.reverse.existingName ?? revName], sequence: d.reverse.sequence },
    fwdHit: { name: d.forward.existingName ?? fwdName, start: region.start, end: mod(region.start + lf - 1, N), strand: 1, forward: true, matchLen: lf, oligoLen: lf },
    revHit: { name: d.reverse.existingName ?? revName, start: mod(region.end - lr + 1, N), end: region.end, strand: -1, forward: false, matchLen: lr, oligoLen: lr },
    length: d.length,
  }
}
