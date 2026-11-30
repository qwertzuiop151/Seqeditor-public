// Primer pairs from the oligo tables whose PCR product contains a selected region, ranked by product size (smallest first), each
// simulated on the construct. Pure and deterministic (no React, no store), so it is tested against a brute-force oracle.
//
// WHAT IS REUSED, NOT REBUILT: where an oligo binds is `io/oligoMatch` (indexed, 3'-anchored or full length, circular); the PCR itself
// is `inSilicoPcr` (every binding site of the pair, every product, 5' tails included); the product size is the ONE formula
// `ampliconLength`. This file only pairs a forward hit with a reverse hit, asks whether the product contains the region, and ranks.
//
// "Contains" is measured on the TEMPLATE the product is copied from: from the 5' end of the bases the forward primer anneals with to the
// 5' end of the bases the reverse primer anneals with. A 5' tail that does not pair adds to the product's size but is not template, so
// it never makes a product "contain" bases it does not copy. A primer may sit inside the region (a primer at the edge of a gene
// amplifies exactly that gene), so containment is about the product, not about where the primers lie.
import { cleanBases, isPureAcgt } from '../../util/dna'
import { rangeLength } from '../../util/rangeGeometry'
import { prepareHost, matchOligoIn, type MatchMode, type OligoHit } from '../../io/oligoMatch'
import { ampliconLength, inSilicoPcr, type Amplicon, type PcrPrimer, type PcrResult } from './inSilicoPcr'
import { mod } from '../../util/circular'

export interface RegionOligo {
  name: string
  sequence: string
}

/** One distinct primer sequence with every name it carries in the tables (a re-ordered oligo has two). */
interface RegionPrimer {
  names: string[]
  sequence: string
}

export interface RegionPair {
  fwd: RegionPrimer
  rev: RegionPrimer
  /** Where the forward primer anneals (0-based, top-strand coordinates) and where the reverse one does. */
  fwdHit: OligoHit
  revHit: OligoHit
  /** Product size in bp, 5' tails included: the size `inSilicoPcr` gives for this pair of sites. */
  length: number
}

export interface RegionPrimerOptions {
  mode: MatchMode
  /** Shortest 3' stretch that has to anneal in 'anchored3' mode. */
  minAnchor?: number
  /** Products above this size (bp) are not listed. */
  maxProduct: number
  /** Oligos shorter than this are not considered. */
  minOligoLen?: number
}

interface RegionPrimerResult {
  /** Every pair whose product contains the region and is within `maxProduct`, smallest product first. */
  pairs: RegionPair[]
  /** Distinct primer sequences considered. */
  considered: number
  /** Names of primers that carry an ambiguous base: an exact search cannot place them. */
  degenerate: string[]
}

/** The label of a primer in a list: all its names. */
export const primerLabel = (p: RegionPrimer): string => p.names.join(' / ')

/**
 * How many template bases the product copies: from the first base the forward primer anneals with to the first base the reverse primer anneals with
 * (the pair's `arc` plus the two annealed stretches, minus the shared base). On a circle it reaches or passes the molecule's length when the two 3' ends
 * have crossed.
 */
export function productExtent(f: OligoHit, r: OligoHit, seqLen: number): number {
  const arc = mod(r.start - f.end, seqLen)
  return arc + (f.matchLen - 1) + r.matchLen
}

/** How far the product's template reaches beyond the region: bases before the region (from the forward primer) and after it (to the reverse primer). */
export function flanksOf(f: OligoHit, r: OligoHit, region: { start: number; end: number }, seqLen: number): { before: number; after: number } {
  return { before: mod(region.start - f.start, seqLen), after: mod(r.end - region.end, seqLen) }
}

/**
 * Does the product from the forward primer's annealing start to the reverse primer's annealing start contain the region?
 * `region` is 0-based inclusive; start > end means it spans the origin.
 */
export function productContainsRegion(
  f: OligoHit,
  r: OligoHit,
  region: { start: number; end: number },
  seqLen: number,
  circular: boolean,
): boolean {
  const regionLen = rangeLength(region.start, region.end, seqLen)
  if (!circular) {
    if (region.start > region.end) return false // a linear molecule has no origin to span
    return region.start >= f.start && region.end <= r.end
  }
  const extent = productExtent(f, r, seqLen)
  // a product as long as the whole molecule (or longer: the two 3' ends have crossed) copies every base of it
  if (extent >= seqLen) return true
  const offset = mod(region.start - f.start, seqLen)
  return offset + regionLen <= extent
}

export function findRegionPrimerPairs(
  sequence: string,
  circular: boolean,
  oligos: RegionOligo[],
  region: { start: number; end: number },
  opts: RegionPrimerOptions,
): RegionPrimerResult {
  const seq = cleanBases(sequence)
  const N = seq.length
  const minOligoLen = Math.max(1, opts.minOligoLen ?? 10)

  // one primer per distinct sequence, carrying every name it has
  const bySequence = new Map<string, RegionPrimer>()
  const degenerate: string[] = []
  for (const o of oligos) {
    const s = cleanBases(o.sequence)
    if (s.length < minOligoLen) continue
    if (!isPureAcgt(s)) {
      degenerate.push(o.name)
      continue
    }
    const held = bySequence.get(s)
    if (held) {
      if (!held.names.includes(o.name)) held.names.push(o.name)
    } else bySequence.set(s, { names: [o.name], sequence: s })
  }
  const primers = [...bySequence.values()]
  if (N === 0 || primers.length === 0 || region.start < 0 || region.end < 0 || region.start >= N || region.end >= N) {
    return { pairs: [], considered: primers.length, degenerate }
  }

  // Thousands of oligos meet ONE construct here, so the 10-mer index pays off at any size (the matcher's own cut-off of 20 kb is for a
  // handful of oligos). Measured on pDC126f (8.7 kb) x 2198 real oligos, 3'-anchored: 891 ms scanning, see the real-tables gate.
  const ix = prepareHost(seq, circular, Math.max(...primers.map((p) => p.sequence.length)), { minIndexedLength: 0 })
  const fwd: { primer: RegionPrimer; hit: OligoHit }[] = []
  const rev: { primer: RegionPrimer; hit: OligoHit }[] = []
  for (const primer of primers) {
    for (const hit of matchOligoIn(ix, { name: primer.names[0], sequence: primer.sequence }, { mode: opts.mode, minAnchor: opts.minAnchor, minOligoLen })) {
      ;(hit.forward ? fwd : rev).push({ primer, hit })
    }
  }

  const pairs: RegionPair[] = []
  for (const f of fwd) {
    for (const r of rev) {
      const length = ampliconLength(f.hit.end + 1, r.hit.start + 1, f.hit.oligoLen, r.hit.oligoLen, N, circular)
      if (length === null || length > opts.maxProduct) continue
      if (!productContainsRegion(f.hit, r.hit, region, N, circular)) continue
      pairs.push({ fwd: f.primer, rev: r.primer, fwdHit: f.hit, revHit: r.hit, length })
    }
  }
  pairs.sort(
    (a, b) =>
      a.length - b.length ||
      primerLabel(a.fwd).localeCompare(primerLabel(b.fwd)) ||
      primerLabel(a.rev).localeCompare(primerLabel(b.rev)) ||
      a.fwdHit.start - b.fwdHit.start ||
      a.revHit.start - b.revHit.start,
  )
  return { pairs, considered: primers.length, degenerate }
}

interface SimulatedPair {
  pair: RegionPair
  /** Every product the two primers make on the construct (the reaction of this pair alone), smallest first. */
  products: Amplicon[]
  /** The product this pair was chosen for: forward and reverse site exactly where the pair binds. */
  intended: Amplicon | null
  /** The whole PCR of the pair, as the PCR check computes it: sites, products, the 3′ match length that was used. */
  result: PcrResult
}

/**
 * The PCR of one pair on the whole construct. `k` is the PCR check's exact 3' match, so the pair gives here what it gives there: a
 * second binding site of either primer shows up as a second product. `maxMismatches` is the PCR check's setting of the same name (0 = exact sites only): the sites and products with
 * mismatches are in `result` (`mismatchSites`, `mismatchAmplicons`); `products` and `intended` stay the exact ones.
 */
export function simulatePair(sequence: string, circular: boolean, pair: RegionPair, k = 12, maxMismatches = 0): SimulatedPair {
  // The primers carry their real names: the PCR result is shown as it is (PcrResultPanel), with "oFwd + oRev" in its tables and on its gel.
  const { fwd: fwdName, rev: revName } = pairPrimerNames(pair)
  const res = inSilicoPcr(sequence, circular, pairPrimers(pair), { k, maxMismatches })
  const a = pair.fwdHit.end + 1
  const b = pair.revHit.start + 1
  // Two primers whose 3' ends crossed make a short product as well as the long one on a circle, from the same two sites: the pair was listed with ONE of them.
  const atSites = res.amplicons.filter((x) => x.fwdPrimer === fwdName && x.revPrimer === revName && x.fwdSite.pos3 === a && x.revSite.pos3 === b)
  const intended = atSites.find((x) => x.length === pair.length) ?? atSites[0] ?? null
  return { pair, products: res.amplicons, intended, result: res }
}

/** A pair of ONE oligo: it binds the template in both orientations (the two ends of an inverted repeat), forward at one site and as the reverse primer at the other. */
export const isOneOligoPair = (pair: Pick<RegionPair, 'fwd' | 'rev'>): boolean => cleanBases(pair.fwd.sequence) === cleanBases(pair.rev.sequence)

/**
 * The names the two primers of a pair carry in a reaction: all the names an oligo has (a re-ordered oligo has two), and the reverse primer marked "(reverse)"
 * when both carry the SAME name over two sequences (two oligo lists, one name, two sequences), since a PCR result is keyed by name. A pair of ONE oligo has one
 * name, because it is one primer. The one definition for the Suggested view's simulation and for the reaction "Open in Manual" hands over (pcr1-04).
 */
export function pairPrimerNames(pair: Pick<RegionPair, 'fwd' | 'rev'>): { fwd: string; rev: string } {
  const fwd = primerLabel(pair.fwd)
  const rev = primerLabel(pair.rev)
  return { fwd, rev: rev === fwd && !isOneOligoPair(pair) ? `${rev} (reverse)` : rev }
}

/**
 * The reaction of a pair: its two primers, or the ONE primer when forward and reverse are one oligo. Listed twice, that oligo bound both places twice over (four
 * sites and four equal products, where the one oligo gives two sites and one product: review findings pcr2-07 and the extra finding of its verifier).
 * The one definition for the Suggested view's simulation and for the reaction "Open in Manual" hands over.
 */
export function pairPrimers(pair: Pick<RegionPair, 'fwd' | 'rev'>): PcrPrimer[] {
  const names = pairPrimerNames(pair)
  const fwd = { name: names.fwd, sequence: pair.fwd.sequence }
  return isOneOligoPair(pair) ? [fwd] : [fwd, { name: names.rev, sequence: pair.rev.sequence }]
}
