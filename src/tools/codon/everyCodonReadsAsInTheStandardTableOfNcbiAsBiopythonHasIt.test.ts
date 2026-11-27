// The genetic code of the Codon window and of the Silent mutations window (geneticCode.ts) against a table that does not come from this repository (review finding cst-01). Every other check of
// "the protein stays the same" reads this same table on both sides, so a wrong entry in it passes all of them (the table says so itself: its own protein check cannot catch it). The oracle is the
// standard code, NCBI translation table 1, written out codon by codon as Biopython 1.88 lists it (Bio.Data.CodonTable.unambiguous_dna_by_id[1]: forward_table plus its stop_codons, generated
// 27.11.2026). Biopython's table 11 (plastid, bacterial) has the same 64 readings and differs from table 1 only in its start codons, which the optimizer never changes; the two usage tables
// the app ships carry the table numbers 11 (chloroplast) and 1 (mitochondrion), and both are held to the table of their own number.
import { describe, expect, it } from 'vitest'
import { AA_TO_CODONS, ALL_CODONS, CODON_TO_AA, synonymousCodons, translate, translateCodon } from './geneticCode'
import { builtinTable, type CodonContext } from './codonTables'

/** codon -> one-letter amino acid ('*' = stop), NCBI translation table 1, as Biopython 1.88 has it. */
const NCBI_TABLE_1: Record<string, string> = {
  AAA: 'K', AAC: 'N', AAG: 'K', AAT: 'N',
  ACA: 'T', ACC: 'T', ACG: 'T', ACT: 'T',
  AGA: 'R', AGC: 'S', AGG: 'R', AGT: 'S',
  ATA: 'I', ATC: 'I', ATG: 'M', ATT: 'I',
  CAA: 'Q', CAC: 'H', CAG: 'Q', CAT: 'H',
  CCA: 'P', CCC: 'P', CCG: 'P', CCT: 'P',
  CGA: 'R', CGC: 'R', CGG: 'R', CGT: 'R',
  CTA: 'L', CTC: 'L', CTG: 'L', CTT: 'L',
  GAA: 'E', GAC: 'D', GAG: 'E', GAT: 'D',
  GCA: 'A', GCC: 'A', GCG: 'A', GCT: 'A',
  GGA: 'G', GGC: 'G', GGG: 'G', GGT: 'G',
  GTA: 'V', GTC: 'V', GTG: 'V', GTT: 'V',
  TAA: '*', TAC: 'Y', TAG: '*', TAT: 'Y',
  TCA: 'S', TCC: 'S', TCG: 'S', TCT: 'S',
  TGA: '*', TGC: 'C', TGG: 'W', TGT: 'C',
  TTA: 'L', TTC: 'F', TTG: 'L', TTT: 'F',
}
/** Biopython's forward table of NCBI table 11 (plastid): the same 64 readings as table 1 (checked when this was generated: the two dictionaries compare equal). */
const NCBI_TABLE_11: Record<string, string> = NCBI_TABLE_1
const BIOPYTHON_TABLE_BY_NUMBER: Record<number, Record<string, string> | undefined> = { 1: NCBI_TABLE_1, 11: NCBI_TABLE_11 }

/** The amino acids of the table and the codons that spell each, grouped by this test (not by the code under test). */
function groupedByAminoAcid(table: Record<string, string>): Record<string, string[]> {
  const groups: Record<string, string[]> = {}
  for (const codon of Object.keys(table).sort()) (groups[table[codon]] ||= []).push(codon)
  return groups
}

describe('the oracle itself', () => {
  it('has the 64 codons of the four bases, three stops, one Met and one Trp, and the 20 amino acids', () => {
    expect(Object.keys(NCBI_TABLE_1)).toHaveLength(64)
    const groups = groupedByAminoAcid(NCBI_TABLE_1)
    expect(groups['*']).toEqual(['TAA', 'TAG', 'TGA'])
    expect(groups.M).toEqual(['ATG'])
    expect(groups.W).toEqual(['TGG'])
    expect(Object.keys(groups).filter((aa) => aa !== '*')).toHaveLength(20)
    // the degeneracy of the standard code: 3 x 6 (L, R, S), 5 x 4, 1 x 3 (I), 9 x 2, 2 x 1
    const sizes = Object.entries(groups).filter(([aa]) => aa !== '*').map(([, codons]) => codons.length).sort((a, b) => a - b)
    expect(sizes).toEqual([1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 4, 4, 4, 4, 4, 6, 6, 6])
  })
})

describe('the genetic code of the app, codon by codon', () => {
  it('reads each of the 64 codons as the standard table does', () => {
    let checked = 0
    for (const [codon, aa] of Object.entries(NCBI_TABLE_1)) {
      expect(CODON_TO_AA[codon], codon).toBe(aa)
      expect(translateCodon(codon), codon).toBe(aa)
      expect(translateCodon(codon.toLowerCase()), codon).toBe(aa)
      checked++
    }
    expect(checked).toBe(64)
  })

  it('holds exactly those 64 codons, each once, and no other entry', () => {
    expect(Object.keys(CODON_TO_AA).sort()).toEqual(Object.keys(NCBI_TABLE_1).sort())
    expect([...ALL_CODONS].sort()).toEqual(Object.keys(NCBI_TABLE_1).sort())
    expect(new Set(ALL_CODONS).size).toBe(64)
  })

  it('lists the synonymous codons of every amino acid as the table groups them, stops included', () => {
    const groups = groupedByAminoAcid(NCBI_TABLE_1)
    let checked = 0
    for (const [aa, codons] of Object.entries(groups)) {
      expect([...AA_TO_CODONS[aa]].sort(), aa).toEqual(codons)
      expect([...synonymousCodons(aa)].sort(), aa).toEqual(codons)
      checked++
    }
    expect(checked).toBe(21)
    expect(Object.keys(AA_TO_CODONS).sort()).toEqual(Object.keys(groups).sort())
    expect(synonymousCodons('X')).toEqual([])
  })

  it('translates a whole sequence through it: every codon in turn', () => {
    const all = Object.keys(NCBI_TABLE_1)
    expect(translate(all.join(''))).toBe(all.map((c) => NCBI_TABLE_1[c]).join(''))
  })
})

describe('every usage table the app ships is read through the table of its own number', () => {
  const hosts: CodonContext[] = ['chloroplast', 'plant_mitochondrion']

  it('the shipped tables are table 11 (chloroplast) and table 1 (mitochondrion)', () => {
    expect(hosts.map((h) => builtinTable(h).tableId)).toEqual([11, 1])
  })

  for (const host of hosts) {
    it(`${host}: the codons of the usage table are the 64 of Biopython's table of its number, and the app's code reads each as that table does`, () => {
      const number = builtinTable(host).tableId
      const reference = BIOPYTHON_TABLE_BY_NUMBER[number]
      expect(reference, `no Biopython table of number ${number} is written out in this test: add it`).toBeDefined()
      const counts = builtinTable(host).counts
      expect(Object.keys(counts).sort()).toEqual(Object.keys(reference!).sort())
      let checked = 0
      for (const codon of Object.keys(counts)) {
        expect(CODON_TO_AA[codon], `${host} ${codon}`).toBe(reference![codon])
        checked++
      }
      expect(checked).toBe(64)
    })
  }
})
