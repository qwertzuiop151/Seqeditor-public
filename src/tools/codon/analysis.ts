import { gcFractionOfLength } from '../../util/dna'
// Read-only analysis quantities for the codon report (port of engine/analysis.py).
import { ALL_CODONS, CODON_TO_AA, AA_TO_CODONS, splitCodons } from './geneticCode'
import { fractionWithinAa, weights, type UsageTable } from './usageTable'

// FULL-LENGTH denominator: an ambiguity code counts as not-GC, because this reports the GC of the
// stretch being designed. The status bar and GC profile use the KNOWN-bases denominator and so read
// higher on a sequence with Ns -- both are correct, see `countBases`.
const gcFrac = gcFractionOfLength

export interface GcStats {
  gc: number
  gc1: number
  gc2: number
  gc3: number
}
export function gcByPosition(dna: string): GcStats {
  const { codons } = splitCodons(dna)
  if (!codons.length) return { gc: gcFrac(dna), gc1: 0, gc2: 0, gc3: 0 }
  const col = (i: number) => codons.map((c) => c[i]).join('')
  return { gc: gcFrac(dna), gc1: gcFrac(col(0)), gc2: gcFrac(col(1)), gc3: gcFrac(col(2)) }
}

function codonDistribution(dna: string): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const c of ALL_CODONS) counts[c] = 0
  for (const c of splitCodons(dna).codons) if (c in counts) counts[c]++
  return counts
}

export interface DistRow {
  codon: string
  aa: string
  seqCount: number
  seqFraction: number
  tableFraction: number
  weight: number
}
export function distributionComparison(dna: string, table: UsageTable): DistRow[] {
  const obs = codonDistribution(dna)
  const tFrac = fractionWithinAa(table)
  const w = weights(table)
  const groupTotal: Record<string, number> = {}
  for (const [aa, codons] of Object.entries(AA_TO_CODONS)) groupTotal[aa] = codons.reduce((s, c) => s + obs[c], 0)
  return ALL_CODONS.map((codon) => {
    const aa = CODON_TO_AA[codon]
    const grp = groupTotal[aa] ?? 0
    return {
      codon,
      aa,
      seqCount: obs[codon],
      seqFraction: grp ? obs[codon] / grp : 0,
      tableFraction: tFrac[codon] ?? 0,
      weight: w[codon] ?? 0,
    }
  })
}

// --- direct repeats --------------------------------------------------------
// Why this is reported at all: an optimizer that spells one amino acid exactly one way turns every
// repeated dipeptide into a byte-identical 6 bp direct repeat, and a direct repeat is where a
// construct loses the stretch between two copies to recombination (pDC135/pDC136 both lost their
// endolysin that way). So the window states the repeat content of what it produced instead of
// leaving it to be discovered in the lab. Direct repeats only — same strand, same orientation.

export const REPEAT_UNIT = 8

export interface RepeatStats {
  /** Length of the longest stretch that occurs more than once. */
  longest: number
  /** How many distinct REPEAT_UNIT-long stretches occur more than once. */
  repeatedUnits: number
}

function hasRepeatOfLength(s: string, k: number): boolean {
  if (k <= 0 || k > s.length) return false
  const seen = new Set<string>()
  for (let i = 0; i + k <= s.length; i++) {
    const sub = s.slice(i, i + k)
    if (seen.has(sub)) return true
    seen.add(sub)
  }
  return false
}

export function repeatStats(dna: string, unit = REPEAT_UNIT): RepeatStats {
  const s = dna.toUpperCase()
  // Longest repeated substring by binary search: if a stretch of length k occurs twice, so does its
  // (k-1)-prefix, which makes "does a repeat of length k exist" monotone in k.
  let lo = 0
  let hi = s.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (hasRepeatOfLength(s, mid)) lo = mid
    else hi = mid - 1
  }
  const counts = new Map<string, number>()
  for (let i = 0; i + unit <= s.length; i++) {
    const sub = s.slice(i, i + unit)
    counts.set(sub, (counts.get(sub) ?? 0) + 1)
  }
  let repeatedUnits = 0
  counts.forEach((n) => { if (n > 1) repeatedUnits++ })
  return { longest: lo, repeatedUnits }
}

export interface ChangeSummary {
  codonsCompared: number
  codonsChanged: number
  fractionChanged: number
}
export function changeSummary(inDna: string, outDna: string): ChangeSummary {
  const a = splitCodons(inDna).codons
  const b = splitCodons(outDna).codons
  const n = Math.min(a.length, b.length)
  let changed = 0
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) changed++
  return { codonsCompared: n, codonsChanged: changed, fractionChanged: n ? changed / n : 0 }
}
