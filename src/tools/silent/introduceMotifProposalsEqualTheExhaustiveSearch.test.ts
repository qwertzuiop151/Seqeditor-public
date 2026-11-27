// "Introduce a site" (whole-app review stage 2, cs1-07) used to scan the whole region for every start position and every synonymous combination: 4 to 8 s per chip on a
// 3 kb CDS. The fast version places the motif per codon (silentMutation.ts) and must give EXACTLY the proposals the exhaustive search gave: the same sites, the same
// cheapest rewrite with the same tie-breaks, the same strand, the same order, the same cut by `limit`. This file does not test the fast version against my
// expectations, it tests it against the search it replaced (introduceMotifExhaustiveSearchReference.ts, a copy of the old code that shares nothing with the new one except the
// untouched genetic code and IUPAC regex, and that reads a motif written as RNA as DNA, as the app does since cs1-09), over random coding sequences and real, degenerate,
// palindromic, non-palindromic, RNA-spelled and lower-case motifs, with sites that already exist, sites that one synonymous rewrite away, ambiguity codes, partial last codons, windows,
// offsets and limits. `canIntroduceMotif` is held to the same standard. A comparison of two empty lists proves nothing, so the cases are counted: enough of them must have a proposal.
import { describe, expect, it } from 'vitest'
import { canIntroduceMotif, introduceMotif, type CodingRegion, type SearchWindow } from './silentMutation'
import { referenceCanIntroduceMotif, referenceIntroduceMotif } from './introduceMotifExhaustiveSearchReference'
import { AA_TO_CODONS, ALL_CODONS, CODON_TO_AA } from '../codon/geneticCode'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// How many of the random cases below must have a proposal for the comparison to say anything. Measured 27.11.2026 on the cases of the seeds below (500 cases: 131 with a proposal, 16 of them
// RNA-spelled; 168 where a site can be made, 23 RNA-spelled; 300 RNA cases against their DNA spelling: 75 with a proposal, 89 where a site can be made); before the cases with a site one rewrite
// away were added it was 55 of 500 and none of the RNA ones. The cases are deterministic, so a floor that is met only by chance cannot appear; one that is no longer met says that the cases
// stopped reaching the comparison they exist for.
const FLOOR_WITH_PROPOSALS = 100
const FLOOR_RNA_WITH_PROPOSALS = 10
const FLOOR_CAN_INTRODUCE = 100
const FLOOR_RNA_CAN_INTRODUCE = 15
const FLOOR_TWINS_WITH_PROPOSALS = 50

const BASES = 'TCAG'
/** The bases an IUPAC letter stands for: written out here, so a case that embeds a degenerate site does not read the app's table. */
const CLASS: Record<string, string> = { R: 'AG', Y: 'CT', K: 'GT', M: 'AC', S: 'CG', W: 'AT', B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG', N: 'ACGT', U: 'T' }
const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }

/** [motif, the longest region (in codons) the exhaustive reference can be asked about in a unit test: its cost is the product of the synonyms over the touched codons] */
const MOTIFS: [string, number][] = [
  ['GAATTC', 30], ['GGATCC', 30], ['AAGCTT', 30], ['GTCGAC', 30], // palindromic, 6 nt
  ['GGTCTC', 30], ['GAGACC', 30], ['CGTCTC', 30], ['GAAGAC', 30], // not palindromic: both strands are two different readings
  ['GGNCC', 30], ['GCNGC', 30], ['CCWGG', 30], ['RGATCY', 30], ['YGGCCR', 30], ['GDGCHC', 30], // degenerate
  ['GGATCN', 30], // not palindromic AND degenerate: one window can read as both strands
  ['CGCG', 30], ['GAT', 30], ['TGA', 30], ['ATG', 30], // short, and codons that are stops or have one synonym
  ['GCGGCCGC', 14], ['CCTGCAGG', 14], ['GGCGCGCC', 14], // 8 nt, three to four codons
  ['ACNNNNGTAYC', 6], // 11 nt, up to five codons
  ['AAUAAA', 30], ['GGUCUC', 30], ['GAAUUC', 30], ['RGAUCY', 30], // RNA spelling: read as DNA, U being T (review finding cs1-09); non-palindromic, palindromic and degenerate
  ['gaattc', 30], ['GgTcTc', 30], ['gaauuc', 30], // case of the motif
  ['NNNNNN', 30], // matches everywhere: every place already holds it
]

interface Case {
  region: CodingRegion
  motif: string
  limit: number | undefined
  window: SearchWindow | undefined
}

function randomCase(rnd: () => number, only?: [string, number]): Case {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]
  const [motif, maxCodons] = only ?? pick(MOTIFS)
  const codons = pick([1, 2, 3, 4, 6, 9, 14, 20, 30].filter((n) => n <= maxCodons))
  const base = () => BASES[Math.floor(rnd() * BASES.length)]
  const codon = () => base() + base() + base()
  /** The motif in concrete bases (a degenerate letter by one of its bases, U as T), on either strand. */
  const concreteSite = () => {
    const site = [...motif.toUpperCase()].map((c) => (CLASS[c] ? pick([...CLASS[c]]) : c)).join('')
    return rnd() < 0.5 ? [...site].reverse().map((c) => COMPLEMENT[c] ?? c).join('') : site
  }
  let seq = ''
  for (let i = 0; i < codons; i++) seq += codon()
  /** Where the site was put, when one was. */
  let planted: { at: number; length: number } | null = null
  // a site that is already there, on either strand, at any place (not on a codon border)
  if (rnd() < 0.35 && seq.length >= motif.length) {
    const site = concreteSite()
    const at = Math.floor(rnd() * (seq.length - site.length + 1))
    seq = seq.slice(0, at) + site + seq.slice(at + site.length)
    planted = { at, length: site.length }
  } else if (rnd() < 0.9 && seq.length >= motif.length) {
    // a site that is one synonymous rewrite away: put it in, then spell every codon it lies in another synonymous way (random regions hold such a place seldom, and a comparison of two empty
    // lists says nothing)
    const site = concreteSite()
    const at = Math.floor(rnd() * (seq.length - site.length + 1))
    seq = seq.slice(0, at) + site + seq.slice(at + site.length)
    for (let i = Math.floor(at / 3) * 3; i < at + site.length && i + 3 <= seq.length; i += 3) {
      const synonyms = AA_TO_CODONS[CODON_TO_AA[seq.slice(i, i + 3)]]
      seq = seq.slice(0, i) + pick(synonyms) + seq.slice(i + 3)
    }
    planted = { at, length: site.length }
  }
  if (rnd() < 0.15) seq = seq.slice(0, 3) + pick(['N', 'R', 'Y']) + seq.slice(4) // an ambiguity code makes one codon unknown: it keeps its bases
  if (rnd() < 0.15) seq = [...seq].map((c) => (rnd() < 0.4 ? c.toLowerCase() : c)).join('')
  if (rnd() < 0.2) seq += pick(['A', 'GC', 'tg']) // a partial last codon is not touched by any goal
  const len = seq.length
  const w = rnd()
  const window: SearchWindow | undefined =
    w < 0.4
      ? undefined
      : w < 0.65
        ? { from: Math.floor(rnd() * (len + 4)) - 2, to: Math.floor(rnd() * (len + 4)) - 2 }
        : w < 0.8
          ? planted
            ? { from: planted.at - Math.floor(rnd() * 5), to: planted.at + planted.length - 1 + Math.floor(rnd() * 5) } // around the place of the site, the edges not always on it
            : { from: Math.floor(rnd() * len), to: len - 1 }
          : w < 0.9
            ? { from: len + 10, to: len + 20 }
            : w < 0.95
              ? { from: Infinity, to: -Infinity } // the window of a selection that holds no coding base
              : { from: 0, to: len - 1 }
  const limit = pick([undefined, undefined, undefined, 0, 1, 3, 1000])
  return { region: { offset: pick([0, 0, 7, 1200]), sequence: seq }, motif, limit, window }
}

const show = (c: Case) => JSON.stringify({ seq: c.region.sequence, offset: c.region.offset, motif: c.motif, limit: c.limit, window: c.window })
const isRna = (motif: string) => /U/i.test(motif)

describe('introduceMotif gives the proposals of the exhaustive search it replaced', () => {
  it('over 500 random cases: the same proposals in the same order, field for field, and a good part of the cases have proposals', () => {
    const rnd = mulberry32(20261124)
    const different: string[] = []
    let withProposals = 0
    let rnaWithProposals = 0
    for (let i = 0; i < 500; i++) {
      const c = randomCase(rnd)
      const want = referenceIntroduceMotif(c.region, c.motif, c.limit, c.window)
      const got = introduceMotif(c.region, c.motif, c.limit, c.window)
      if (JSON.stringify(got) !== JSON.stringify(want)) different.push(show(c))
      if (want.length > 0) withProposals++
      if (want.length > 0 && isRna(c.motif)) rnaWithProposals++
    }
    expect(different).toEqual([])
    // the comparison is of two LISTS: where both are empty it shows nothing
    expect(withProposals).toBeGreaterThanOrEqual(FLOOR_WITH_PROPOSALS)
    expect(rnaWithProposals).toBeGreaterThanOrEqual(FLOOR_RNA_WITH_PROPOSALS)
  }, 120_000)

  it('every region of two codons against degenerate motifs whose top and bottom strand can be made at the same cost (the tie is decided the way the search decided it)', () => {
    // Random regions meet this seldom: it needs a window that one rewrite of the first codon turns into the top-strand reading and another, of the second codon, into the
    // bottom-strand reading, both for the same number of bases. The search took the combination with the earliest synonym in the first codon, and so must the fast version.
    const different: string[] = []
    let withProposals = 0
    for (const motif of ['GGANNN', 'NNNTCC', 'GGAN', 'GANNTC', 'RGANNN']) {
      for (const a of ALL_CODONS) {
        for (const b of ALL_CODONS) {
          const region = { offset: 0, sequence: a + b }
          const got = introduceMotif(region, motif)
          if (JSON.stringify(got) !== JSON.stringify(referenceIntroduceMotif(region, motif))) different.push(`${motif} ${a}${b}`)
          if (got.length > 0) withProposals++
        }
      }
    }
    expect(different).toEqual([])
    expect(withProposals).toBeGreaterThan(1000) // 5 motifs x 4,096 pairs of codons: most of them can be turned into a site
  }, 120_000)

  it('and the same ANSWER to "can this site be created here?", the cases that can being a good part of them', () => {
    const rnd = mulberry32(107)
    const different: string[] = []
    let yes = 0
    let rnaYes = 0
    for (let i = 0; i < 500; i++) {
      const c = randomCase(rnd)
      const want = referenceCanIntroduceMotif(c.region, c.motif, c.window)
      if (canIntroduceMotif(c.region, c.motif, c.window) !== want) different.push(show(c))
      if (want) yes++
      if (want && isRna(c.motif)) rnaYes++
    }
    expect(different).toEqual([])
    expect(yes).toBeGreaterThanOrEqual(FLOOR_CAN_INTRODUCE)
    expect(rnaYes).toBeGreaterThanOrEqual(FLOOR_RNA_CAN_INTRODUCE)
  }, 120_000)

  it('a hand-worked case: Glu Phe (GAG TTT) becomes the EcoRI site GAATTC by two synonymous bases, reported in construct coordinates', () => {
    // GAG -> GAA is Glu again and TTT -> TTC is Phe again: the site needs the A and the C, so one base changes in each codon and two in all (written by hand, not taken from the code)
    const proposals = introduceMotif({ offset: 100, sequence: 'GAGTTT' }, 'GAATTC')
    expect(proposals).toEqual([
      {
        codonIndices: [0, 1],
        edits: [
          { position: 102, from: 'G', to: 'A' },
          { position: 105, from: 'T', to: 'C' },
        ],
        codonChanges: [
          { index: 0, from: 'GAG', to: 'GAA', aa: 'E' },
          { index: 1, from: 'TTT', to: 'TTC', aa: 'F' },
        ],
        changedBases: 2,
        siteStart: 100,
        siteEnd: 105,
        strand: '+',
      },
    ])
  })

  it('a site that is already there is not offered again, on the strand it is on', () => {
    // GAATTC is its own reverse complement: one reading, already present at 0
    expect(introduceMotif({ offset: 0, sequence: 'GAATTC' }, 'GAATTC')).toEqual([])
  })
})

// A motif written as RNA is read as DNA, U being T (review finding cs1-09 = cs2-13): the window had matched only the opposite strand for it. The reference had kept the old reading, so the
// comparison above gave "the same answer as before" for RNA motifs, and no case of it had a proposal: the assertion is turned round here (review finding cst-07).
describe('a motif written as RNA is the motif written as DNA', () => {
  const RNA: [string, number][] = [['AAUAAA', 30], ['GGUCUC', 30], ['GAAUUC', 30], ['RGAUCY', 30], ['gaauuc', 30]]
  const asDna = (motif: string) => motif.replace(/U/gi, 'T')

  it('over random regions, both strands: the proposals and the answer of the app and of the reference are those of the DNA spelling, and most cases have proposals', () => {
    const rnd = mulberry32(31)
    let checked = 0
    let withProposals = 0
    let can = 0
    for (const only of RNA) {
      for (let i = 0; i < 60; i++) {
        const c = randomCase(rnd, only)
        const twin = asDna(c.motif)
        const dna = introduceMotif(c.region, twin, c.limit, c.window)
        expect(JSON.stringify(introduceMotif(c.region, c.motif, c.limit, c.window)), show(c)).toBe(JSON.stringify(dna))
        expect(JSON.stringify(referenceIntroduceMotif(c.region, c.motif, c.limit, c.window)), show(c)).toBe(JSON.stringify(referenceIntroduceMotif(c.region, twin, c.limit, c.window)))
        expect(canIntroduceMotif(c.region, c.motif, c.window), show(c)).toBe(canIntroduceMotif(c.region, twin, c.window))
        expect(referenceCanIntroduceMotif(c.region, c.motif, c.window), show(c)).toBe(referenceCanIntroduceMotif(c.region, twin, c.window))
        checked++
        if (dna.length > 0) withProposals++
        if (canIntroduceMotif(c.region, twin, c.window)) can++
      }
    }
    expect(checked).toBe(300)
    expect(withProposals).toBeGreaterThanOrEqual(FLOOR_TWINS_WITH_PROPOSALS)
    expect(can).toBeGreaterThanOrEqual(FLOOR_TWINS_WITH_PROPOSALS)
  }, 120_000)

  it('hand-worked, on the top strand: Asn Lys (AAC AAG) becomes AAU AAA, the site AAUAAA, by two synonymous bases', () => {
    // AAC -> AAT is Asn again and AAG -> AAA is Lys again; the first and the last three bases of the site are the codons, so one base changes in each (written by hand)
    const expected = [
      {
        codonIndices: [0, 1],
        edits: [
          { position: 2, from: 'C', to: 'T' },
          { position: 5, from: 'G', to: 'A' },
        ],
        codonChanges: [
          { index: 0, from: 'AAC', to: 'AAT', aa: 'N' },
          { index: 1, from: 'AAG', to: 'AAA', aa: 'K' },
        ],
        changedBases: 2,
        siteStart: 0,
        siteEnd: 5,
        strand: '+',
      },
    ]
    expect(introduceMotif({ offset: 0, sequence: 'AACAAG' }, 'AAUAAA')).toEqual(expected)
    expect(introduceMotif({ offset: 0, sequence: 'AACAAG' }, 'AATAAA')).toEqual(expected)
    expect(referenceIntroduceMotif({ offset: 0, sequence: 'AACAAG' }, 'AAUAAA')).toEqual(expected)
    expect(canIntroduceMotif({ offset: 0, sequence: 'AACAAG' }, 'AAUAAA')).toBe(true)
    expect(referenceCanIntroduceMotif({ offset: 0, sequence: 'AACAAG' }, 'AAUAAA')).toBe(true)
  })

  it('hand-worked, on the bottom strand: Phe Ile (TTC ATA) becomes TTT ATT, the reverse complement of AAUAAA, which the other strand reads as the motif', () => {
    // the reverse complement of AATAAA is TTTATT: TTC -> TTT is Phe again and ATA -> ATT is Ile again
    const expected = [
      {
        codonIndices: [0, 1],
        edits: [
          { position: 2, from: 'C', to: 'T' },
          { position: 5, from: 'A', to: 'T' },
        ],
        codonChanges: [
          { index: 0, from: 'TTC', to: 'TTT', aa: 'F' },
          { index: 1, from: 'ATA', to: 'ATT', aa: 'I' },
        ],
        changedBases: 2,
        siteStart: 0,
        siteEnd: 5,
        strand: '-',
      },
    ]
    expect(introduceMotif({ offset: 0, sequence: 'TTCATA' }, 'AAUAAA')).toEqual(expected)
    expect(referenceIntroduceMotif({ offset: 0, sequence: 'TTCATA' }, 'AAUAAA')).toEqual(expected)
  })

  it('a site that is there already, written as DNA, is not offered again for the RNA spelling of the same motif', () => {
    expect(introduceMotif({ offset: 0, sequence: 'AATAAA' }, 'AAUAAA')).toEqual([])
    expect(referenceIntroduceMotif({ offset: 0, sequence: 'AATAAA' }, 'AAUAAA')).toEqual([])
  })
})
