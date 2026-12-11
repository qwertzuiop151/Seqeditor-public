// The two codon usage tables the app ships, each by what is in it (review finding cst-05). They were pinned by "64 counts and a sum above 1,000", which any table of either organelle meets:
// the chloroplast entry could load the mitochondrion file (codonTables.ts) and nothing noticed, although the two differ in all 64 codons. The numbers below were read from the two JSON files
// of tables/ by a script of their own (not by the code under test) on 27.11.2026: the tobacco plastid table is built from 57 highly expressed genes of NC_001879.2 (NCBI table 11), the tobacco
// mitochondrial one from 42 curated genes of NC_006581 (NCBI table 1).
import { describe, expect, it } from 'vitest'
import { builtinTable, type CodonContext } from './codonTables'
import { AA_TO_CODONS } from './geneticCode'
import { weights } from './usageTable'

interface Expected {
  tableId: number
  species: string
  compartment: string
  accession: string
  genes: number
  /** the sum of the 64 counts, and how many of them are of codons that end in G or C */
  total: number
  thirdPositionGc: number
  /** a few single counts */
  counts: Record<string, number>
  /** the codon of weight 1 (the most used synonym) of some amino acids */
  best: Record<string, string>
}

const EXPECTED: Record<CodonContext, Expected> = {
  chloroplast: {
    tableId: 11,
    species: 'Nicotiana tabacum',
    compartment: 'chloroplast',
    accession: 'NC_001879.2 (plastome)',
    genes: 57,
    total: 10142,
    thirdPositionGc: 3004,
    counts: { TTA: 352, GGT: 342, GGA: 304, ATG: 240, TAA: 0 },
    best: { L: 'TTA', G: 'GGT', V: 'GTA', R: 'CGT' },
  },
  plant_mitochondrion: {
    tableId: 1,
    species: 'Nicotiana tabacum',
    compartment: 'plant_mitochondrion',
    accession: 'NC_006581 (curated modern annotation)',
    genes: 42,
    total: 11440,
    thirdPositionGc: 4243,
    counts: { TTA: 288, GGT: 255, GGA: 295, ATG: 296, TAA: 20 },
    best: { L: 'TTA', G: 'GGA', V: 'GTT', R: 'AGA' },
  },
  porphyridium_nuclear: {
    tableId: 1,
    species: 'Porphyridium purpureum',
    compartment: 'nuclear',
    accession: 'GCA_008690995.1',
    genes: 9898,
    total: 5119555,
    thirdPositionGc: 3243317,
    counts: { CTG: 152461, GGC: 142664, GTG: 175961, CGC: 133965, ATG: 128734, TAA: 2929, TGA: 4241 },
    best: { L: 'CTG', G: 'GGC', V: 'GTG', R: 'CGC' },
  },
}
const HOSTS = Object.keys(EXPECTED) as CodonContext[]

describe('each shipped usage table is the table of its own organelle', () => {
  for (const host of HOSTS) {
    const want = EXPECTED[host]

    it(`${host}: table number, compartment, source accession and number of genes`, () => {
      const t = builtinTable(host)
      expect(t.tableId).toBe(want.tableId)
      expect(t.provenance.compartment).toBe(want.compartment)
      expect(t.provenance.accession).toBe(want.accession)
      expect(t.provenance.nGenes).toBe(want.genes)
      expect(t.provenance.species).toBe(want.species)
    })

    it(`${host}: the sum of the counts, those of codons ending in G or C, and single counts`, () => {
      const t = builtinTable(host)
      const entries = Object.entries(t.counts)
      expect(entries).toHaveLength(64)
      expect(entries.reduce((n, [, c]) => n + c, 0)).toBe(want.total)
      expect(entries.filter(([codon]) => 'GC'.includes(codon[2])).reduce((n, [, c]) => n + c, 0)).toBe(want.thirdPositionGc)
      for (const [codon, count] of Object.entries(want.counts)) expect(t.counts[codon], codon).toBe(count)
    })

    it(`${host}: the most used synonym of Leu, Gly, Val and Arg`, () => {
      const w = weights(builtinTable(host))
      let checked = 0
      for (const [aa, codon] of Object.entries(want.best)) {
        expect(AA_TO_CODONS[aa].filter((c) => w[c] === 1), aa).toEqual([codon])
        checked++
      }
      expect(checked).toBe(4)
    })
  }
})
