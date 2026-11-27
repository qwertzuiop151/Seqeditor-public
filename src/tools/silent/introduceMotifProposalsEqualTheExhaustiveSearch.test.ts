// "Introduce a site" (whole-app review stage 2, cs1-07) used to scan the whole region for every start position and every synonymous combination: 4 to 8 s per chip on a
// 3 kb CDS. The fast version places the motif per codon (silentMutation.ts) and must give EXACTLY the proposals the exhaustive search gave: the same sites, the same
// cheapest rewrite with the same tie-breaks, the same strand, the same order, the same cut by `limit`. This file does not test the fast version against my
// expectations, it tests it against the search it replaced (introduceMotifExhaustiveSearchReference.ts, a verbatim copy of the old code that shares nothing with the new
// one except the untouched genetic code and IUPAC regex), over random coding sequences and real, degenerate, palindromic, non-palindromic, RNA-spelled and lower-case
// motifs, with sites that already exist, ambiguity codes, partial last codons, windows, offsets and limits. `canIntroduceMotif` is held to the same standard.
import { describe, expect, it } from 'vitest'
import { canIntroduceMotif, introduceMotif, type CodingRegion, type SearchWindow } from './silentMutation'
import { referenceCanIntroduceMotif, referenceIntroduceMotif } from './introduceMotifExhaustiveSearchReference'
import { ALL_CODONS } from '../codon/geneticCode'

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
  ['AAUAAA', 30], // RNA spelling: matches only the opposite strand reading (review finding cs1-09, not changed here): the same answer as before is what counts
  ['gaattc', 30], ['GgTcTc', 30], // case of the motif
  ['NNNNNN', 30], // matches everywhere: every place already holds it
]

interface Case {
  region: CodingRegion
  motif: string
  limit: number | undefined
  window: SearchWindow | undefined
}

function randomCase(rnd: () => number): Case {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]
  const [motif, maxCodons] = pick(MOTIFS)
  const codons = pick([1, 2, 3, 4, 6, 9, 14, 20, 30].filter((n) => n <= maxCodons))
  const base = () => BASES[Math.floor(rnd() * BASES.length)]
  const codon = () => base() + base() + base()
  let seq = ''
  for (let i = 0; i < codons; i++) seq += codon()
  // a site that is already there, on either strand, at any place (not on a codon border)
  if (rnd() < 0.35 && seq.length >= motif.length) {
    let site = [...motif.toUpperCase()].map((c) => (CLASS[c] ? pick([...CLASS[c]]) : c)).join('')
    if (rnd() < 0.5) site = [...site].reverse().map((c) => COMPLEMENT[c] ?? c).join('')
    const at = Math.floor(rnd() * (seq.length - site.length + 1))
    seq = seq.slice(0, at) + site + seq.slice(at + site.length)
  }
  if (rnd() < 0.15) seq = seq.slice(0, 3) + pick(['N', 'R', 'Y']) + seq.slice(4) // an ambiguity code makes one codon unknown: it keeps its bases
  if (rnd() < 0.15) seq = [...seq].map((c) => (rnd() < 0.4 ? c.toLowerCase() : c)).join('')
  if (rnd() < 0.2) seq += pick(['A', 'GC', 'tg']) // a partial last codon is not touched by any goal
  const len = seq.length
  const w = rnd()
  const window: SearchWindow | undefined =
    w < 0.45
      ? undefined
      : w < 0.8
        ? { from: Math.floor(rnd() * (len + 4)) - 2, to: Math.floor(rnd() * (len + 4)) - 2 }
        : w < 0.9
          ? { from: len + 10, to: len + 20 }
          : w < 0.95
            ? { from: Infinity, to: -Infinity } // the window of a selection that holds no coding base
            : { from: 0, to: len - 1 }
  const limit = pick([undefined, undefined, undefined, 0, 1, 3, 1000])
  return { region: { offset: pick([0, 0, 7, 1200]), sequence: seq }, motif, limit, window }
}

const show = (c: Case) => JSON.stringify({ seq: c.region.sequence, offset: c.region.offset, motif: c.motif, limit: c.limit, window: c.window })

describe('introduceMotif gives the proposals of the exhaustive search it replaced', () => {
  it('over 500 random cases: the same proposals in the same order, field for field', () => {
    const rnd = mulberry32(20261124)
    const different: string[] = []
    for (let i = 0; i < 500; i++) {
      const c = randomCase(rnd)
      const want = referenceIntroduceMotif(c.region, c.motif, c.limit, c.window)
      const got = introduceMotif(c.region, c.motif, c.limit, c.window)
      if (JSON.stringify(got) !== JSON.stringify(want)) different.push(show(c))
    }
    expect(different).toEqual([])
  }, 120_000)

  it('every region of two codons against degenerate motifs whose top and bottom strand can be made at the same cost (the tie is decided the way the search decided it)', () => {
    // Random regions meet this seldom: it needs a window that one rewrite of the first codon turns into the top-strand reading and another, of the second codon, into the
    // bottom-strand reading, both for the same number of bases. The search took the combination with the earliest synonym in the first codon, and so must the fast version.
    const different: string[] = []
    for (const motif of ['GGANNN', 'NNNTCC', 'GGAN', 'GANNTC', 'RGANNN']) {
      for (const a of ALL_CODONS) {
        for (const b of ALL_CODONS) {
          const region = { offset: 0, sequence: a + b }
          if (JSON.stringify(introduceMotif(region, motif)) !== JSON.stringify(referenceIntroduceMotif(region, motif))) different.push(`${motif} ${a}${b}`)
        }
      }
    }
    expect(different).toEqual([])
  }, 120_000)

  it('and the same ANSWER to "can this site be created here?"', () => {
    const rnd = mulberry32(107)
    const different: string[] = []
    for (let i = 0; i < 500; i++) {
      const c = randomCase(rnd)
      if (canIntroduceMotif(c.region, c.motif, c.window) !== referenceCanIntroduceMotif(c.region, c.motif, c.window)) different.push(show(c))
    }
    expect(different).toEqual([])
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
