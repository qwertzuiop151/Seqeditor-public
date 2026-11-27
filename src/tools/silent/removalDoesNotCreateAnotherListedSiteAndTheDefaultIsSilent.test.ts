// Removing a site while other sites are on the list (review finding cs2-10):
//  - an edit that removes one site must not create a site of ANOTHER listed motif (HindIII removed, PstI created, and the window said "Protein unchanged." and offered it ticked);
//  - two rows that rewrite the same codon at different bases are written as one codon in which both changes stand, which can be another amino acid than either alone, and the
//    default selection ticked both: Apply was blocked with a warning that named no row. The default now leaves out a row that does not fit with the ones ticked before it.
import { describe, expect, it } from 'vitest'
import { applyProposals, removeMotif, verifyProteinUnchanged } from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
import { defaultSelection, proposalsAreCompatible, rowKeyOf, selectedRowsOf, type ProposalRow } from './proposalSelection'
import { AA_TO_CODONS, CODON_TO_AA, synonymousCodons } from '../codon/geneticCode'

// ATG AAA GCT TGC AGC GGT TCG GAA: M K A C S G S E; HindIII AAGCTT at 4..9; PstI CTGCAG is not there
const SEQ = 'ATGAAAGCTTGCAGCGGTTCGGAA'
const region = { offset: 0, sequence: SEQ }
const HIND = 'AAGCTT'
const PST = 'CTGCAG'

describe('a removal that must not create another listed site', () => {
  it('premise: the cheapest removal of HindIII on its own creates a PstI site (GCT > GCC, Ala to Ala, puts a C before TGCAG)', () => {
    expect(findMotif(SEQ, HIND)).toHaveLength(1)
    expect(findMotif(SEQ, PST)).toHaveLength(0)
    const [p] = removeMotif(region, HIND)
    const after = applyProposals(region, [p])
    expect(findMotif(after, HIND)).toHaveLength(0)
    expect(findMotif(after, PST).length).toBeGreaterThan(0)
  })

  it('with PstI on the list the proposal is another one: HindIII gone, no PstI, the protein unchanged', () => {
    const proposals = removeMotif(region, HIND, undefined, [HIND, PST])
    expect(proposals).toHaveLength(1)
    const after = applyProposals(region, proposals)
    expect(findMotif(after, HIND)).toHaveLength(0)
    expect(findMotif(after, PST)).toHaveLength(0)
    expect(verifyProteinUnchanged(SEQ, after)).toBe(true)
    expect(proposals[0].changedBases).toBe(1)
  })

  it('the motif itself in the list changes nothing, and neither does a motif the region has no site of that no edit creates', () => {
    const alone = removeMotif(region, HIND)
    expect(removeMotif(region, HIND, undefined, [HIND])).toEqual(alone)
    expect(removeMotif(region, HIND, undefined, ['GGATCC'])).toEqual(alone)
    expect(removeMotif(region, HIND, undefined, [HIND.toLowerCase()])).toEqual(alone)
  })

  it('a site of another listed motif that is already there is not a site the edit created: an edit that leaves it alone, or removes it, is fine', () => {
    const SEQ2 = 'ATGAAAGCTTGCAGCGGTTCGGAAGAATTCTAA' // adds an EcoRI site (GAATTC) at the end
    const reg = { offset: 0, sequence: SEQ2 }
    expect(findMotif(SEQ2, 'GAATTC')).toHaveLength(1)
    const proposals = removeMotif(reg, HIND, undefined, [HIND, 'GAATTC'])
    expect(proposals).toHaveLength(1)
    expect(findMotif(applyProposals(reg, proposals), 'GAATTC')).toHaveLength(1)
  })
})

describe('the check of the other listed motifs reads only the stretch of the rewrite, and finds what a scan of the whole region finds', () => {
  function mulberry(seed: number) {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const AMINO = 'ACDEFGHIKLMNPQRSTVWY'
  const randomCds = (codons: number, rnd: () => number) => {
    let s = 'ATG'
    for (let i = 1; i < codons; i++) {
      const syn = AA_TO_CODONS[AMINO[Math.floor(rnd() * AMINO.length)]]
      s += syn[Math.floor(rnd() * syn.length)]
    }
    return s + 'TAA'
  }
  const keys = (seq: string, m: string) => new Set(findMotif(seq, m).map((h) => `${h.start}:${h.strand}`))

  it('on random coding sequences with several listed enzymes: every proposal removes its site, keeps the protein and creates no site of any listed motif anywhere, and its cost is the cheapest of ALL rewrites that do (a brute force over the synonyms)', () => {
    const rnd = mulberry(20261125)
    // four-cutters: many sites in a coding sequence, so that the listed motifs meet each other's rewrites
    const sites = ['GATC', 'GGCC', 'AGCT', 'TCGA', 'CCGG', 'GCGC', 'CTAG', 'GTAC']
    let proposalsChecked = 0
    let steeredAway = 0 // proposals that differ from the one the same site gets with nothing else on the list: the list changed the answer
    for (let trial = 0; trial < 5; trial++) {
      const seq = randomCds(160, rnd)
      const listed = sites.filter((m) => findMotif(seq, m).length > 0).slice(0, 5)
      const reg = { offset: 0, sequence: seq }
      const codons = seq.match(/.{3}/g)!
      const before = new Map(listed.map((o) => [o, keys(seq, o)]))
      for (const m of listed) {
        const withList = removeMotif(reg, m, undefined, listed)
        const alone = removeMotif(reg, m)
        for (const p of withList) {
          proposalsChecked++
          const after = applyProposals(reg, [p])
          // the site that was asked about is gone, the protein is the same, and no listed motif has a site that was not there before
          expect(findMotif(after, m).length, `${m} gone`).toBeLessThan(before.get(m)!.size)
          expect(verifyProteinUnchanged(seq, after)).toBe(true)
          for (const o of listed) for (const k of keys(after, o)) expect(before.get(o)!.has(k), `${o} site ${k} was not there before`).toBe(true)
          // the cheapest of all rewrites of the codons under the site with these properties, by brute force
          const hit = findMotif(seq, m).find((h) => h.start === p.siteStart && h.end === p.siteEnd)!
          const under: number[] = []
          for (let c = Math.floor(hit.start / 3); c <= Math.floor(hit.end / 3); c++) under.push(c)
          let cheapest = Infinity
          const walk = (k: number, current: string[], cost: number) => {
            if (cost >= cheapest) return
            if (k === under.length) {
              if (cost === 0) return
              const rebuilt = codons.map((c, i) => (under.includes(i) ? current[under.indexOf(i)] : c)).join('')
              const hitsNow = findMotif(rebuilt, m)
              if (hitsNow.some((h) => h.start === hit.start && h.strand === hit.strand) || hitsNow.length >= before.get(m)!.size) return
              for (const o of listed) for (const key of keys(rebuilt, o)) if (!before.get(o)!.has(key)) return
              cheapest = cost
              return
            }
            for (const syn of synonymousCodons(CODON_TO_AA[codons[under[k]]])) {
              walk(k + 1, [...current, syn], cost + [...syn].filter((b, i) => b !== codons[under[k]][i]).length)
            }
          }
          walk(0, [], 0)
          expect(p.changedBases, `${m} at ${p.siteStart}: the cheapest rewrite that creates no listed site`).toBe(cheapest)
          const same = alone.find((a) => a.siteStart === p.siteStart && a.strand === p.strand)
          if (!same || same.edits.map((e) => `${e.position}${e.to}`).join() !== p.edits.map((e) => `${e.position}${e.to}`).join()) steeredAway++
        }
      }
    }
    expect(proposalsChecked).toBeGreaterThan(20)
    expect(steeredAway, 'the list made a difference to some proposal of the corpus: the check is exercised').toBeGreaterThan(0)
  })
})

describe('proposals that rewrite one codon', () => {
  const row = (index: number, from: string, to: string, site: number): ProposalRow => ({
    proposal: { siteStart: site, siteEnd: site + 5, changedBases: 1, codonChanges: [{ index, from, to, aa: 'R' }] },
    motifLabel: `m${site}`,
  })

  it('CGA > AGA and CGA > CGT are each Arg, together AGT is Ser: not compatible; CGA > AGA with CGA > CGG together is AGG, Arg: compatible; one base to two letters: not', () => {
    expect(proposalsAreCompatible(row(5, 'CGA', 'AGA', 10).proposal, row(5, 'CGA', 'CGT', 20).proposal)).toBe(false)
    expect(proposalsAreCompatible(row(5, 'CGA', 'AGA', 10).proposal, row(5, 'CGA', 'CGG', 20).proposal)).toBe(true)
    expect(proposalsAreCompatible(row(5, 'CGA', 'CGG', 10).proposal, row(5, 'CGA', 'CGT', 20).proposal)).toBe(false)
    expect(proposalsAreCompatible(row(5, 'CGA', 'AGA', 10).proposal, row(6, 'CGA', 'CGT', 20).proposal)).toBe(true) // another codon
  })

  it('the default selection ticks what can be written together: the first row, then the rows that fit, and not the one that would change the amino acid', () => {
    const rows = [row(5, 'CGA', 'AGA', 10), row(5, 'CGA', 'CGT', 20), row(9, 'GGT', 'GGC', 30)]
    const picked = defaultSelection(rows, 'remove')
    expect(selectedRowsOf(rows, picked).map((r) => r.motifLabel)).toEqual(['m10', 'm30'])
    expect(picked.has(rowKeyOf(rows[1], 1))).toBe(false)
  })

  it('what the default writes is silent: both rewrites of the Arg codon together are not, the default has one', () => {
    // CGA at codon 1: two sites to remove, one rewrite each (C>A and A>T), each silent alone
    const seq = 'ATGCGATAA'
    const region2 = { offset: 0, sequence: seq }
    const a = { codonIndices: [1], edits: [{ position: 3, from: 'C', to: 'A' }], codonChanges: [{ index: 1, from: 'CGA', to: 'AGA', aa: 'R' }], changedBases: 1, siteStart: 0, siteEnd: 5, strand: '+' as const }
    const b = { codonIndices: [1], edits: [{ position: 5, from: 'A', to: 'T' }], codonChanges: [{ index: 1, from: 'CGA', to: 'CGT', aa: 'R' }], changedBases: 1, siteStart: 2, siteEnd: 7, strand: '+' as const }
    expect(verifyProteinUnchanged(seq, applyProposals(region2, [a]))).toBe(true)
    expect(verifyProteinUnchanged(seq, applyProposals(region2, [b]))).toBe(true)
    expect(verifyProteinUnchanged(seq, applyProposals(region2, [a, b]))).toBe(false)
    const rows: ProposalRow[] = [{ proposal: a, motifLabel: 'A' }, { proposal: b, motifLabel: 'B' }]
    const chosen = selectedRowsOf(rows, defaultSelection(rows, 'remove')).map((r) => r.proposal as typeof a)
    expect(chosen).toHaveLength(1)
    expect(verifyProteinUnchanged(seq, applyProposals(region2, chosen))).toBe(true)
  })

  it('rows without codon changes (the shape of the old tests) are taken as compatible, and the introduce goal still ticks nothing', () => {
    const plain: ProposalRow[] = [
      { proposal: { siteStart: 0, siteEnd: 5, changedBases: 1 }, motifLabel: 'A' },
      { proposal: { siteStart: 0, siteEnd: 5, changedBases: 2 }, motifLabel: 'B' },
    ]
    expect(selectedRowsOf(plain, defaultSelection(plain, 'remove')).map((r) => r.motifLabel)).toEqual(['A', 'B'])
    expect(defaultSelection(plain, 'introduce').size).toBe(0)
  })
})
