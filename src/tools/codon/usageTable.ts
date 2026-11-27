// Codon usage table + CAI/weights (port of codon-optimizer engine/usage_table.py). Holds a raw
// count per codon; derives relative-adaptiveness weights w = f/f_max (per amino acid) and the CAI.
import { ALL_CODONS, AA_TO_CODONS, CODON_TO_AA, splitCodons } from './geneticCode'

const DEFAULT_WEIGHT_FLOOR = 0.01
const CAI_EXCLUDED = new Set(['M', 'W', '*']) // single-codon AAs + stop, by convention

export interface Provenance {
  source?: string
  species?: string
  compartment?: string
  taxid?: string
  accession?: string
  note?: string
  nGenes?: number
}

export interface UsageTable {
  counts: Record<string, number>
  tableId: number
  provenance: Provenance
  weightFloor: number
}

export function makeUsageTable(
  counts: Record<string, number>,
  tableId: number,
  provenance: Provenance = {},
  weightFloor = DEFAULT_WEIGHT_FLOOR,
): UsageTable {
  const full: Record<string, number> = {}
  for (const c of ALL_CODONS) full[c] = Math.max(0, Math.floor(counts[c] ?? 0))
  return { counts: full, tableId, provenance, weightFloor }
}

/** Relative adaptiveness w for every codon (spec 5.2). */
export function weights(t: UsageTable): Record<string, number> {
  const w: Record<string, number> = {}
  for (const codons of Object.values(AA_TO_CODONS)) {
    const fmax = Math.max(...codons.map((c) => t.counts[c]))
    for (const c of codons) {
      if (fmax <= 0) w[c] = 1.0 // no data for this AA at all → neutral
      else if (t.counts[c] <= 0) w[c] = t.weightFloor
      else w[c] = t.counts[c] / fmax
    }
  }
  return w
}

/** Each codon's share among its synonymous group (0-1). */
export function fractionWithinAa(t: UsageTable): Record<string, number> {
  const frac: Record<string, number> = {}
  for (const codons of Object.values(AA_TO_CODONS)) {
    const groupTotal = codons.reduce((s, c) => s + t.counts[c], 0)
    for (const c of codons) frac[c] = groupTotal ? t.counts[c] / groupTotal : 0
  }
  return frac
}

/** CAI of a DNA sequence against this table; null if no codons counted (all Met/Trp/stop). */
export function cai(t: UsageTable, dna: string): number | null {
  const w = weights(t)
  const { codons } = splitCodons(dna)
  let lnSum = 0
  let n = 0
  for (const codon of codons) {
    const aa = CODON_TO_AA[codon] ?? 'X'
    if (CAI_EXCLUDED.has(aa) || aa === 'X') continue
    lnSum += Math.log(w[codon] ?? t.weightFloor)
    n += 1
  }
  return n === 0 ? null : Math.exp(lnSum / n)
}

// --- loaders ---------------------------------------------------------------

/** Load a table from the shipped JSON shape `{ translationTable, counts, provenance }`. */
export function loadTableJson(obj: {
  translationTable: number
  counts: Record<string, number>
  provenance?: Provenance
}): UsageTable {
  return makeUsageTable(obj.counts, obj.translationTable, obj.provenance ?? {})
}

/** Load a table from the codon-optimizer Appendix-A.1 TSV text (for a user-supplied custom table). */
export function loadTableTsv(text: string, tableId: number): UsageTable {
  const counts: Record<string, number> = {}
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#') || line.startsWith('codon')) continue
    const parts = line.split('\t')
    const codon = parts[0]?.trim().toUpperCase().replace(/U/g, 'T')
    const count = Number(parts[2])
    if (codon && Number.isFinite(count)) counts[codon] = count
  }
  return makeUsageTable(counts, tableId, { source: 'custom TSV' })
}
