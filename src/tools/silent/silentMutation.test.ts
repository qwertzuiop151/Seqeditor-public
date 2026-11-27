// Silent mutations (#81): the protein may never change, and the edit must be the SMALLEST one.
import { describe, expect, it } from 'vitest'
import {
  adjustGc,
  applyProposals,
  introduceMotif,
  removeMotif,
  verifyProteinUnchanged,
  type CodingRegion,
} from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
import { translate } from '../codon/geneticCode'
import { gcFractionOfLength } from '../../util/dna'

/** A region built from codons, so the frame is unambiguous in the test itself. */
const region = (codons: string[], offset = 0): CodingRegion => ({ offset, sequence: codons.join('') })

describe('findMotif', () => {
  it('finds a site on BOTH strands — a recognition site is double-stranded', () => {
    // GAATTC is palindromic, so one hit; GGATCC likewise. Use a non-palindromic one to see the point.
    const hits = findMotif('AAAAGGTCTCAAAA', 'GGTCTC') // BsaI, not palindromic
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ start: 4, end: 9, strand: '+' })
    // Its reverse complement is GAGACC — present on the bottom strand of this construct:
    const rc = findMotif('AAAAGAGACCAAAA', 'GGTCTC')
    expect(rc).toHaveLength(1)
    expect(rc[0].strand).toBe('-')
  })

  it('finds OVERLAPPING occurrences — two overlapping sites are two sites', () => {
    expect(findMotif('AAAAAA', 'AAA').map((h) => h.start)).toEqual([0, 1, 2, 3])
  })

  it('honours IUPAC codes in the motif', () => {
    // GGNCC matches GGACC and GGTCC alike.
    expect(findMotif('TTGGACCTT', 'GGNCC')).toHaveLength(1)
    expect(findMotif('TTGGTCCTT', 'GGNCC')).toHaveLength(1)
    expect(findMotif('TTGGAACTT', 'GGNCC')).toHaveLength(0)
  })
})

describe('removeMotif', () => {
  it('destroys an EcoRI site without touching the protein', () => {
    // GAA TTC = Glu-Phe. Both have synonyms (GAG, TTT), so the site can be broken silently.
    const r = region(['ATG', 'GAA', 'TTC', 'AAA'])
    const before = translate(r.sequence)
    const props = removeMotif(r, 'GAATTC')
    expect(props).toHaveLength(1)
    const after = applyProposals(r, props)
    expect(findMotif(after, 'GAATTC')).toHaveLength(0)
    expect(translate(after)).toBe(before)
    expect(verifyProteinUnchanged(r.sequence, after)).toBe(true)
  })

  it('reports the MINIMAL edit — one base, not a rewritten codon', () => {
    const r = region(['ATG', 'GAA', 'TTC', 'AAA'])
    const [p] = removeMotif(r, 'GAATTC')
    expect(p.changedBases).toBe(1)
    expect(p.edits).toHaveLength(1)
    // And it is reported in CONSTRUCT coordinates, which is what the user reads off the map.
    expect(p.edits[0].position).toBeGreaterThanOrEqual(3)
    expect(p.edits[0].position).toBeLessThanOrEqual(8)
  })

  it('offsets are absolute — a region that does not start at base 0 still reports true positions', () => {
    const r = region(['ATG', 'GAA', 'TTC', 'AAA'], 1200)
    const [p] = removeMotif(r, 'GAATTC')
    expect(p.edits[0].position).toBeGreaterThanOrEqual(1203)
    expect(p.siteStart).toBe(1203)
  })

  it('says nothing rather than something wrong when the site cannot be broken silently', () => {
    // ATG (Met) and TGG (Trp) are the two amino acids with a SINGLE codon each. A site sitting
    // entirely inside them cannot be removed without changing the protein — and the honest answer
    // is an empty list, not a proposal that alters it.
    const r = region(['ATG', 'TGG'])
    expect(findMotif(r.sequence, 'ATGTGG')).toHaveLength(1)
    expect(removeMotif(r, 'ATGTGG')).toEqual([])
  })

  it('never trades one site for another — the whole region is re-scanned', () => {
    const r = region(['ATG', 'GAA', 'TTC', 'GAA', 'TTC', 'AAA'])
    const props = removeMotif(r, 'GAATTC')
    const after = applyProposals(r, props)
    expect(findMotif(after, 'GAATTC')).toHaveLength(0)
    expect(verifyProteinUnchanged(r.sequence, after)).toBe(true)
  })
})

describe('introduceMotif', () => {
  it('creates a site where synonymous codons allow it, protein unchanged', () => {
    // GAG TTT = Glu-Phe; GAA TTC is the same protein and IS an EcoRI site.
    const r = region(['ATG', 'GAG', 'TTT', 'AAA'])
    expect(findMotif(r.sequence, 'GAATTC')).toHaveLength(0)
    const props = introduceMotif(r, 'GAATTC')
    expect(props.length).toBeGreaterThan(0)
    const after = applyProposals(r, [props[0]])
    expect(findMotif(after, 'GAATTC').length).toBeGreaterThan(0)
    expect(verifyProteinUnchanged(r.sequence, after)).toBe(true)
  })

  it('ranks by how few bases change, cheapest first', () => {
    const r = region(['ATG', 'GAG', 'TTT', 'GAA', 'TTT', 'AAA'])
    const props = introduceMotif(r, 'GAATTC')
    expect(props.length).toBeGreaterThan(1)
    for (let i = 1; i < props.length; i++) {
      expect(props[i].changedBases).toBeGreaterThanOrEqual(props[i - 1].changedBases)
    }
  })

  it('returns nothing where the protein forbids it', () => {
    // Met-Trp-Met: three single-codon amino acids, nothing can be rewritten at all.
    const r = region(['ATG', 'TGG', 'ATG'])
    expect(introduceMotif(r, 'GAATTC')).toEqual([])
  })

  it('every proposal really is silent, over a longer random-ish region', () => {
    const r = region(['ATG', 'GCT', 'GAG', 'TTT', 'CTG', 'AAA', 'GGT', 'TCA', 'CCG', 'TAA'])
    for (const p of introduceMotif(r, 'GGATCC')) {
      const after = applyProposals(r, [p])
      expect(verifyProteinUnchanged(r.sequence, after)).toBe(true)
    }
  })
})

describe('adjustGc', () => {
  it('raises GC toward the target with synonymous swaps only', () => {
    const r = region(['ATG', 'GCA', 'CTA', 'CCA', 'TTA', 'GGA', 'AAA'])
    const plan = adjustGc(r, 0.6)
    expect(plan.gcAfter).toBeGreaterThan(plan.gcBefore)
    expect(verifyProteinUnchanged(r.sequence, plan.result)).toBe(true)
  })

  it('lowers GC toward the target too', () => {
    const r = region(['ATG', 'GCG', 'CTG', 'CCG', 'GGC', 'CGC'])
    const plan = adjustGc(r, 0.4)
    expect(plan.gcAfter).toBeLessThan(plan.gcBefore)
    expect(verifyProteinUnchanged(r.sequence, plan.result)).toBe(true)
  })

  it('reports falling SHORT instead of changing the protein to hit a number', () => {
    // Met-Trp only: GC is fixed at 4/6 and no synonymous move exists. Asking for 10% must not
    // produce edits, and must SAY that the target was not reached.
    const r = region(['ATG', 'TGG'])
    const plan = adjustGc(r, 0.1)
    expect(plan.proposals).toEqual([])
    expect(plan.short).toBe(true)
    expect(plan.gcAfter).toBe(plan.gcBefore)
  })

  it('gcFractionOfLength counts G and C only, over the whole length', () => {
    expect(gcFractionOfLength('GGCC')).toBe(1)
    expect(gcFractionOfLength('ATAT')).toBe(0)
    expect(gcFractionOfLength('GATC')).toBe(0.5)
    expect(gcFractionOfLength('')).toBe(0)
  })
})

describe('the guarantee that matters', () => {
  it('no goal ever changes the protein, across all three', () => {
    // EcoRI GAATTC stands over Glu Phe (GAA TTC) and can be removed; BamHI GGATCC can be made of Gly Ser (GGT TCT, two synonymous bases); the GC can be raised by the synonyms of Leu, Ala, Lys
    const r = region(['ATG', 'GAA', 'TTC', 'CTG', 'GCA', 'AAA', 'GGT', 'TCT', 'TAA'])
    const removed = removeMotif(r, 'GAATTC')
    const introduced = introduceMotif(r, 'GGATCC')
    const adjusted = adjustGc(r, 0.65).proposals
    // each goal contributes: a goal with no proposal in the region would leave nothing to check of it (the BamHI site was out of reach of the region this test used first)
    expect(removed.length).toBeGreaterThan(0)
    expect(introduced.length).toBeGreaterThan(0)
    expect(adjusted.length).toBeGreaterThan(0)
    let checked = 0
    for (const p of [...removed, ...introduced.slice(0, 5), ...adjusted]) {
      expect(verifyProteinUnchanged(r.sequence, applyProposals(r, [p]))).toBe(true)
      checked++
    }
    expect(checked).toBe(removed.length + Math.min(introduced.length, 5) + adjusted.length)
  })
})
