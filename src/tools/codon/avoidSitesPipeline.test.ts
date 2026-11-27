// Does "avoid these sites" actually remove the site — and keep the protein?
//
// The point of the feature (2026-07-26): a restriction site the user does not want in the
// result has to be coded away. BsaI/BsmBI below are just real sites to test with — no enzyme class is
// privileged. Two properties must hold TOGETHER; either alone is
// worthless: the site is GONE, and the translation is UNCHANGED.
import { describe, it, expect } from 'vitest'
import { optimizeSequence } from './pipeline'
import { builtinTable } from './codonTables'
import { defaultConstraintSet, forbiddenMotifConstraint } from './constraints'
import { translate } from './geneticCode'

const BSAI = 'GGTCTC'
const BSMBI = 'CGTCTC'

const withAvoid = (motifs: string[], context = 'chloroplast') => {
  const base = defaultConstraintSet(context)
  return {
    ...base,
    positional: [...base.positional, forbiddenMotifConstraint(motifs, 'forbidden-site', {})],
  }
}

const run = (sequence: string, motifs: string[]) =>
  optimizeSequence({
    sequence,
    isProtein: false,
    table: builtinTable('chloroplast'),
    strategy: 'max_cai',
    seed: null,
    constraints: withAvoid(motifs),
    context: 'chloroplast',
  })

const sitesIn = (dna: string, motifs: string[]) =>
  forbiddenMotifConstraint(motifs, 'forbidden-site', {}).violations(dna)

describe('codon optimization with an avoid list', () => {
  // A CDS carrying GGTCTC in frame: ATG GGT CTC ... — "GGT CTC" = Gly-Leu, and both amino acids have
  // synonymous codons, so the site CAN be coded away without touching the protein.
  const cds = 'ATG' + 'GGTCTC' + 'GAAGAACTGTTTACCGGTGTTGTTCCGATTCTGGTTGAAAAATAA'

  it('the site is really there to begin with (otherwise the test proves nothing)', () => {
    expect(sitesIn(cds, [BSAI]).length).toBeGreaterThan(0)
  })

  it('removes the BsaI site', () => {
    const r = run(cds, [BSAI])
    expect(sitesIn(r.optimizedDna, [BSAI])).toEqual([])
  })

  it('keeps the protein identical while doing so', () => {
    const r = run(cds, [BSAI])
    expect(translate(r.optimizedDna)).toBe(translate(cds))
    expect(r.optimizedDna).toHaveLength(cds.length)
  })

  it('searches BOTH strands — the reverse complement of the site is avoided too', () => {
    // GAGACC is the reverse complement of GGTCTC; in frame as GAG ACC (Glu-Thr).
    const revSite = 'ATG' + 'GAGACC' + 'GAAGAACTGTTTACCGGTGTTGTTCCGATTAAATAA'
    expect(sitesIn(revSite, [BSAI]).length).toBeGreaterThan(0) // the constraint sees it
    const r = run(revSite, [BSAI])
    expect(sitesIn(r.optimizedDna, [BSAI])).toEqual([])
  })

  it('handles several sites at once', () => {
    const both = 'ATG' + 'GGTCTC' + 'AAA' + 'CGTCTC' + 'GAAGAACTGTTTACCGGTGTTTAA'
    expect(sitesIn(both, [BSAI, BSMBI]).length).toBeGreaterThanOrEqual(2)
    const r = run(both, [BSAI, BSMBI])
    expect(sitesIn(r.optimizedDna, [BSAI, BSMBI])).toEqual([])
  })

  it('does not invent changes when there is nothing to avoid', () => {
    const clean = 'ATGGAAGAACTGTTTACCGGTGTTGTTCCGATTCTGGTTGAAAAATAA'
    expect(sitesIn(clean, [BSAI])).toEqual([])
    const withList = run(clean, [BSAI]).optimizedDna
    const withoutList = optimizeSequence({
      sequence: clean,
      isProtein: false,
      table: builtinTable('chloroplast'),
      strategy: 'max_cai',
      seed: null,
      constraints: defaultConstraintSet('chloroplast'),
      context: 'chloroplast',
    }).optimizedDna
    expect(withList).toBe(withoutList)
  })

  // The CAUSAL claim: it is the avoid list that removes the motif, not the optimization happening to
  // do it anyway. Same input, same strategy, only the list differs — so a motif taken FROM the
  // unguarded output must survive there and be gone once it is on the list. (Worth pinning: in the
  // live harness the planted BsaI site had already vanished from the default max_cai output, which
  // would have made a naive "site gone" check prove nothing.)
  it('is the reason the motif disappears — the same run without the list keeps it', () => {
    const cds = 'ATG' + 'GAAGAACTGTTTACCGGTGTTGTTCCGATTCTGGTTGAAAAAGGTGCTAGCAAA'.repeat(2) + 'TAA'
    const plain = optimizeSequence({
      sequence: cds,
      isProtein: false,
      table: builtinTable('chloroplast'),
      strategy: 'max_cai',
      seed: null,
      constraints: defaultConstraintSet('chloroplast'),
      context: 'chloroplast',
    }).optimizedDna
    // A 6-mer straight out of the unguarded result, in the middle where codons have alternatives.
    const motif = plain.slice(30, 36)
    expect(plain).toContain(motif)
    const guarded = run(cds, [motif])
    expect(sitesIn(guarded.optimizedDna, [motif])).toEqual([])
    expect(translate(guarded.optimizedDna)).toBe(translate(cds))
  })

  // The honest failure case the UI has to report rather than hide. Note what did NOT work as an
  // example: a GGTCTC overlapping the start codon IS removable, because only its first G belongs to
  // ATG and the next codon (GTC = Val) has synonyms. A truly stuck motif needs codons with NO
  // alternative: Met (ATG) and Trp (TGG) are the genetic code's only single-codon amino acids, so
  // ATGTGG is forced by the protein Met-Trp and cannot be coded away at all.
  it('REPORTS a motif it cannot remove instead of pretending it is gone', () => {
    const stuck = 'ATG' + 'TGG' + 'GAAGAACTGTTTACCGGTGTTTAA' // Met-Trp-...
    expect(sitesIn(stuck, ['ATGTGG']).length).toBeGreaterThan(0)
    const r = run(stuck, ['ATGTGG'])
    const left = sitesIn(r.optimizedDna, ['ATGTGG'])
    expect(left.length).toBeGreaterThan(0) // still there — and the view says so, in warn styling
    expect(translate(r.optimizedDna)).toBe(translate(stuck)) // the protein was NOT sacrificed for it
  })
})
