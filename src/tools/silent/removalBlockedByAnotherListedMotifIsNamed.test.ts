// A site to remove that has no row because every rewrite that removes it creates a site of ANOTHER listed motif (whole-app review stage 2, the side finding of cs2-10): the window offered no row
// and, where nothing else was listed, blamed Met and Trp codons. It names the site and the condition instead. The premise is worked out by a brute force over the synonymous codons
// (AA_TO_CODONS), not by the code under test.
import { describe, expect, it } from 'vitest'
import { AA_TO_CODONS, CODON_TO_AA } from '../codon/geneticCode'
import { removalsOfMotif, removeMotif } from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
import { removalNotes, type BlockedSite } from './removalNotes'

// CAT GAC CAC GTT = H D H V. ACGT (the site to remove) lies at 7..10, across CAC and GTT; CATG (the other listed motif) is there at 0..3.
// Of the synonymous rewrites only CAC to CAT breaks ACGT (GTN keeps G and T of the site), and that puts CATG at 6..9.
const SEQ = 'CATGACCACGTT'
const region = { offset: 0, sequence: SEQ }
const SITE = 'ACGT'
const OTHER = 'CATG'

/** Every sequence the synonymous codons of SEQ make, by brute force. */
function allSynonymousVariants(seq: string): string[] {
  const codons = seq.match(/.{3}/g)!
  return codons.reduce<string[]>((acc, codon) => acc.flatMap((prefix) => AA_TO_CODONS[CODON_TO_AA[codon]].map((c) => prefix + c)), [''])
}

describe('the premise of the case (by brute force, not by the code under test)', () => {
  const variants = allSynonymousVariants(SEQ)

  it('the sequence has the site once and the other motif once', () => {
    expect(findMotif(SEQ, SITE)).toHaveLength(1)
    expect(findMotif(SEQ, OTHER)).toHaveLength(1)
  })

  it('every synonymous rewrite that removes the site makes a site of the other motif where there was none, and some rewrite does remove it', () => {
    const there = new Set(findMotif(SEQ, OTHER).map((h) => `${h.start}:${h.strand}`)) // a site the rewrite leaves or breaks is no harm; one that is NEW is
    const removing = variants.filter((v) => findMotif(v, SITE).length === 0)
    expect(removing.length).toBeGreaterThan(0)
    for (const v of removing) expect(findMotif(v, OTHER).some((h) => !there.has(`${h.start}:${h.strand}`)), v).toBe(true)
  })
})

describe('removalsOfMotif', () => {
  it('alone, the site has a proposal (control: a rewrite exists)', () => {
    const alone = removalsOfMotif(region, SITE)
    expect(alone.proposals).toHaveLength(1)
    expect(alone.blocked).toEqual([])
  })

  it('with the other motif listed, the site has no proposal and is named as blocked, with its place and strand', () => {
    const listed = removalsOfMotif(region, SITE, undefined, [SITE, OTHER])
    expect(listed.proposals).toEqual([])
    expect(listed.blocked).toEqual([{ siteStart: 7, siteEnd: 10, strand: '+' }])
  })

  it('the other motif has a proposal of its own and nothing blocked (its removal creates no site of the first)', () => {
    const other = removalsOfMotif(region, OTHER, undefined, [SITE, OTHER])
    expect(other.blocked).toEqual([])
  })

  it('removeMotif gives the proposals of removalsOfMotif, as it did', () => {
    expect(removeMotif(region, SITE, undefined, [SITE, OTHER])).toEqual(removalsOfMotif(region, SITE, undefined, [SITE, OTHER]).proposals)
    expect(removeMotif(region, SITE)).toEqual(removalsOfMotif(region, SITE).proposals)
  })

  it('a site that no synonymous codon can change (Met and Trp have one codon each) is not blocked: it has no rewrite at all', () => {
    // ATG TGG = M W; ATGT lies in the two codons, and neither has a synonym
    const fixed = { offset: 0, sequence: 'ATGTGG' }
    expect(findMotif(fixed.sequence, 'ATGT')).toHaveLength(1)
    expect(removalsOfMotif(fixed, 'ATGT', undefined, ['ATGT', 'CATG'])).toEqual({ proposals: [], blocked: [] })
  })

  it('an occurrence outside the searched window is neither proposed nor blocked', () => {
    expect(removalsOfMotif(region, SITE, { from: 0, to: 1 }, [SITE, OTHER])).toEqual({ proposals: [], blocked: [] })
  })
})

describe('the sentences under the proposals of a removal', () => {
  const hind = { motif: 'AAGCTT', label: 'HindIII' }
  const pst = { motif: 'CTGCAG', label: 'PstI' }
  const bam = { motif: 'GGATCC', label: 'BamHI' }
  const blocked = (motif: string, label: string, from: number, to: number): BlockedSite => ({ motif, label, from, to })

  it('name the site and the condition where a site is blocked by another listed motif, also while other rows are there', () => {
    const notes = removalNotes({ motifs: [hind, pst], absent: [], blocked: [blocked('AAGCTT', 'HindIII', 2151, 2156)], anyRow: true })
    expect(notes).toEqual(['HindIII 2,151-2,156: cannot be removed without creating a site of another listed motif.'])
  })

  it('say nothing of a motif without an occurrence where other rows are there (as before), and say it where no row is', () => {
    expect(removalNotes({ motifs: [hind, bam], absent: [bam], blocked: [], anyRow: true })).toEqual([])
    expect(removalNotes({ motifs: [bam], absent: [bam], blocked: [], anyRow: false })).toEqual(['BamHI: no occurrence in the selected coding region.'])
  })

  it('blame Met and Trp codons only for a motif that is there, has no row and is not blocked', () => {
    const notes = removalNotes({ motifs: [hind, pst, bam], absent: [bam], blocked: [blocked('AAGCTT', 'HindIII', 5, 10)], anyRow: false })
    expect(notes).toEqual([
      'BamHI: no occurrence in the selected coding region.',
      'HindIII 5-10: cannot be removed without creating a site of another listed motif.',
      'PstI: cannot be removed by synonymous substitution (site within Met/Trp codons).',
    ])
    // the blocked motif is not also blamed on Met and Trp
    expect(notes.join(' ')).not.toMatch(/HindIII: cannot be removed by synonymous/)
  })

  it('list at most eight sites and end in an ellipsis', () => {
    const many = Array.from({ length: 10 }, (_, i) => blocked('AAGCTT', 'HindIII', 100 + i, 105 + i))
    const [note] = removalNotes({ motifs: [hind, pst], absent: [], blocked: many, anyRow: true })
    expect(note.split(', ').length).toBe(9) // eight sites and the ellipsis
    expect(note.startsWith('HindIII 100-105, HindIII 101-106')).toBe(true)
    expect(note).toContain('HindIII 107-112, …: cannot be removed')
    expect(note).not.toContain('HindIII 108-113')
  })

  it('say nothing where nothing is wrong', () => {
    expect(removalNotes({ motifs: [hind, pst], absent: [], blocked: [], anyRow: true })).toEqual([])
    expect(removalNotes({ motifs: [], absent: [], blocked: [], anyRow: false })).toEqual([])
  })
})
