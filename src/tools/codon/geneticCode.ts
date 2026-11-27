// Genetic code for the codon optimizer (port of codon-optimizer engine/genetic_code.py). NCBI
// tables 11 (chloroplast) and 1 (plant mitochondrion / standard) share the SAME codon→amino-acid
// forward table — they differ only in START codons, which optimization never changes. So one
// standard code map serves both contexts; the table id is kept only as metadata.
const BASES = 'TCAG'
// All 64 codons in NCBI order (base1 outer, base3 inner) — matches the ncbieaa string index.
export const ALL_CODONS: string[] = []
for (const a of BASES) for (const b of BASES) for (const c of BASES) ALL_CODONS.push(a + b + c)

// NCBI transl_table=1 / =11 amino-acid string (64 chars, '*' = stop), aligned to ALL_CODONS.
// CRITICAL: the ATx quartet is 'IIIM' (ATT/ATC/ATA = Ile, ATG = Met) — the STANDARD code.
// It is NOT 'IIMM' (that assigns ATA=Met, the vertebrate-MITOCHONDRIAL code, table 2). A wrong
// ATA=Met here silently mis-encodes Met residues as ATA (=Ile) during optimization, and the
// pipeline protein self-check cannot catch it (it uses this same table on both sides). Do not "fix".
const NCBI_AAS = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'

export const CODON_TO_AA: Record<string, string> = {}
ALL_CODONS.forEach((c, i) => {
  CODON_TO_AA[c] = NCBI_AAS[i]
})

// Amino acid → its synonymous codons, in fixed ALL_CODONS order (stable).
export const AA_TO_CODONS: Record<string, string[]> = {}
for (const c of ALL_CODONS) {
  const aa = CODON_TO_AA[c]
  ;(AA_TO_CODONS[aa] ||= []).push(c)
}

/** Translate a single codon; unknown/ambiguous (N etc.) → 'X'. */
export function translateCodon(codon: string): string {
  return CODON_TO_AA[codon.toUpperCase()] ?? 'X'
}

/** Synonymous codons for an amino acid (fixed order); [] for unknown. */
export function synonymousCodons(aa: string): string[] {
  return AA_TO_CODONS[aa] ? [...AA_TO_CODONS[aa]] : []
}

/** Split a DNA string into in-frame codons + a 0-2 nt trailing remainder. */
export function splitCodons(dna: string): { codons: string[]; remainder: string } {
  const s = dna.toUpperCase()
  const nFull = Math.floor(s.length / 3)
  const codons: string[] = []
  for (let i = 0; i < nFull; i++) codons.push(s.slice(i * 3, i * 3 + 3))
  return { codons, remainder: s.slice(nFull * 3) }
}

/** Translate in-frame DNA → protein (trailing 1-2 nt ignored). */
export function translate(dna: string): string {
  return splitCodons(dna).codons.map(translateCodon).join('')
}
