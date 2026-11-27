// Optimization strategies (port of codon-optimizer engine/strategies). Max-CAI is deterministic;
// frequency-matched and top-CAI are seeded weighted sampling.
import { synonymousCodons } from './geneticCode'
import { weights, type UsageTable } from './usageTable'
import { mulberry32, weightedChoice } from './rng'

export interface StrategyResult {
  dna: string
  usedSeed: number | null
  /** Mean number of codons that were available per residue (1.0 = no choice was ever made). */
  meanChoices: number
}

export type StrategyName = 'max_cai' | 'frequency_matched' | 'top_cai'

// Max CAI: for each residue pick the best synonym by (weight, count, alphabetical) — deterministic.
export function maxCai(protein: string, table: UsageTable): StrategyResult {
  const w = weights(table)
  const out: string[] = []
  for (const aa of protein) {
    const syns = synonymousCodons(aa)
    if (!syns.length) throw new Error(`amino acid ${aa} has no synonymous codons`)
    let best = syns[0]
    for (const c of syns.slice(1)) {
      if (w[c] > w[best]) best = c
      else if (w[c] === w[best] && table.counts[c] > table.counts[best]) best = c
      else if (w[c] === w[best] && table.counts[c] === table.counts[best] && c < best) best = c
    }
    out.push(best)
  }
  return { dna: out.join(''), usedSeed: null, meanChoices: protein.length ? 1 : 0 }
}

// Frequency-matched: sample each residue's codon proportional to its natural count. Seedable.
function frequencyMatched(protein: string, table: UsageTable, seed: number | null): StrategyResult {
  const usedSeed = seed ?? Math.floor(Math.random() * 2 ** 32)
  const rng = mulberry32(usedSeed)
  const out: string[] = []
  let choices = 0
  for (const aa of protein) {
    const syns = synonymousCodons(aa)
    if (!syns.length) throw new Error(`amino acid ${aa} has no synonymous codons`)
    choices += syns.length
    out.push(weightedChoice(syns, syns.map((c) => table.counts[c]), rng))
  }
  return { dna: out.join(''), usedSeed, meanChoices: protein.length ? choices / protein.length : 0 }
}

// --- top-CAI sampling ------------------------------------------------------
// Max-CAI spells one amino acid exactly ONE way for the whole sequence, so every repeated dipeptide
// becomes a byte-identical 6 bp direct repeat BY CONSTRUCTION — the repeat content of the output is
// then a property of the protein's dipeptide composition rather than of chance, and a direct repeat
// is where a construct loses a stretch to recombination. Frequency-matched breaks the monotony but
// samples the whole synonymous set including rare codons, and pays for it in CAI.
// Top-CAI keeps only the codons that are nearly as good as the best one and samples within those.
// (Requested 2026-08-17 from the standalone codon-optimizer, commit 5668422.)

export interface TopCaiOptions {
  /** Keep synonyms with relative adaptiveness w >= wMin (best synonym = 1.0). */
  wMin: number
  /** Additionally cap the shortlist to the n highest-weight codons (null = no cap). */
  topN: number | null
  /** Sample uniformly within the shortlist instead of weight-proportionally. */
  uniform: boolean
}

export const DEFAULT_TOP_CAI: TopCaiOptions = { wMin: 0.5, topN: null, uniform: false }

/**
 * The synonymous codons that count as near-best for one residue, deterministically ordered
 * (weight desc, then codon asc) so the result never depends on the order AA_TO_CODONS happens to
 * hold. The best codon is always kept, so the shortlist is never empty.
 */
export function shortlist(
  syns: string[],
  w: Record<string, number>,
  wMin: number,
  topN: number | null,
): string[] {
  const ordered = [...syns].sort((a, b) => (w[b] ?? 0) - (w[a] ?? 0) || (a < b ? -1 : a > b ? 1 : 0))
  let keep = ordered.filter((c) => (w[c] ?? 0) >= wMin)
  if (!keep.length) keep = ordered.slice(0, 1)
  if (topN != null && topN > 0) keep = keep.slice(0, topN)
  return keep
}

function topCai(protein: string, table: UsageTable, seed: number | null, opts: TopCaiOptions): StrategyResult {
  const usedSeed = seed ?? Math.floor(Math.random() * 2 ** 32)
  const rng = mulberry32(usedSeed)
  const w = weights(table)
  const out: string[] = []
  let choices = 0
  for (const aa of protein) {
    const syns = synonymousCodons(aa)
    if (!syns.length) throw new Error(`amino acid ${aa} has no synonymous codons`)
    const keep = shortlist(syns, w, opts.wMin, opts.topN)
    choices += keep.length
    if (keep.length === 1) out.push(keep[0])
    else out.push(weightedChoice(keep, keep.map((c) => (opts.uniform ? 1 : w[c])), rng))
  }
  return { dna: out.join(''), usedSeed, meanChoices: protein.length ? choices / protein.length : 0 }
}

export function runStrategy(
  name: StrategyName,
  protein: string,
  table: UsageTable,
  seed: number | null,
  topCaiOpts: TopCaiOptions = DEFAULT_TOP_CAI,
): StrategyResult {
  if (name === 'frequency_matched') return frequencyMatched(protein, table, seed)
  if (name === 'top_cai') return topCai(protein, table, seed, topCaiOpts)
  return maxCai(protein, table)
}
