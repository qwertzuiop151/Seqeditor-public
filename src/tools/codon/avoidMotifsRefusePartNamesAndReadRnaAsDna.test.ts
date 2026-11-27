// What the "excluded sites" field accepts as a motif (review findings cs1-03 = cs2-09 and cs1-09 = cs2-13):
//  - a partly typed enzyme name made of IUPAC letters ("Bsa", "Bam", "Sma", "BamH"; B, S, M, A, H are ambiguity codes) was accepted as a degenerate motif that matched about one
//    position in seven, saved, and applied; a motif needs at least four SPECIFIC bases, as every recognition site of the enzyme database has;
//  - a motif written as RNA (AAUAAA, GGUCUC) was accepted and then searched for with a literal U, which no base of a construct is: it matched only the opposite strand, so the window said "No
//    AAUAAA site" with AATAAA in the sequence. U is T.
import { describe, expect, it } from 'vitest'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { findMotif } from '../../enzymes/motifSearch'
import { forbiddenMotifConstraint } from './constraints'
import { isValidMotif, loadAvoidMotifs, MIN_SPECIFIC_BASES, resolveAvoidToken } from './avoidMotifs'

const enzymes = getAllEnzymeDefs({})
const names = new Set(enzymes.map((e) => e.name.toLowerCase()))

describe('a partly typed enzyme name is no motif', () => {
  it('needs four specific bases: "Bsa", "Bsm", "BamH", "Sma", "Dra", "Stu" are refused, a real motif of four or more is not', () => {
    expect(MIN_SPECIFIC_BASES).toBe(4)
    for (const t of ['bsa', 'Bsm', 'BamH', 'Bam', 'Sma', 'Sac', 'Bst', 'Ban', 'Dra', 'Stu', 'Acc', 'NNNN', 'RYRYRY']) expect(isValidMotif(t), t).toBe(false)
    for (const t of ['GGTCTC', 'gaattc', 'GGWCC', 'GATC', 'RGCGCY', 'GAANNNNTTC', 'AAUAAA']) expect(isValidMotif(t), t).toBe(true)
  })

  it('every recognition site of the enzyme database is still a motif, so no enzyme name resolves to nothing', () => {
    expect(enzymes.length).toBeGreaterThan(300)
    const bad = enzymes.filter((e) => resolveAvoidToken(e.name, enzymes)?.motif !== e.site.toUpperCase()).map((e) => e.name)
    expect(bad).toEqual([])
  })

  it('no start of an enzyme name (three letters or more, made of IUPAC letters, itself no name) resolves to a motif: it was 115 of the 353 names', () => {
    const accepted: string[] = []
    for (const e of enzymes) {
      for (let k = 3; k < e.name.length; k++) {
        const prefix = e.name.slice(0, k)
        if (names.has(prefix.toLowerCase())) continue
        if (resolveAvoidToken(prefix, enzymes)) accepted.push(prefix)
      }
    }
    expect(accepted).toEqual([])
  })

  it('"Bsa" resolves to nothing, so the picker names the condition and adds no chip; the full name still resolves to its site', () => {
    expect(resolveAvoidToken('Bsa', enzymes)).toBeNull()
    expect(resolveAvoidToken('BsaI', enzymes)).toMatchObject({ motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true })
  })

  it('a remembered list loses a chip that is no motif (the "BSA" chip older builds saved)', () => {
    const store = { getItem: () => JSON.stringify([{ motif: 'BSA', label: 'BSA', fromEnzyme: false }, { motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true }]), setItem: () => undefined }
    expect(loadAvoidMotifs(store).map((m) => m.motif)).toEqual(['GGTCTC'])
  })
})

describe('a motif written as RNA is read as DNA', () => {
  const TOP = 'CCCAATAAACCC' // AATAAA on the top strand, at 3
  const BOTTOM = 'CCCTTTATTCCC' // the same signal on the bottom strand (TTTATT on the top strand), at 3
  const hits = (motif: string, dna: string) => forbiddenMotifConstraint([motif]).violations(dna).map((v) => v.start)

  it('the codon optimizer\'s constraint finds AAUAAA on both strands, where it found it on the bottom strand only', () => {
    expect(hits('AATAAA', TOP)).toEqual([3])
    expect(hits('AATAAA', BOTTOM)).toEqual([3])
    expect(hits('AAUAAA', TOP)).toEqual([3])
    expect(hits('AAUAAA', BOTTOM)).toEqual([3])
    expect(hits('aauaaa', TOP)).toEqual([3])
  })

  it('the silent mutations search finds it on both strands as well, with the strand it lies on', () => {
    expect(findMotif(TOP, 'AAUAAA').map((h) => [h.start, h.strand])).toEqual([[3, '+']])
    expect(findMotif(BOTTOM, 'AAUAAA').map((h) => [h.start, h.strand])).toEqual([[3, '-']])
  })

  it('BsaI written as RNA (GGUCUC) is BsaI: GGTCTC on the top strand and its reverse complement on the bottom strand', () => {
    expect(hits('GGUCUC', 'AAGGTCTCAA')).toEqual([2])
    expect(hits('GGUCUC', 'AAGAGACCAA')).toEqual([2])
  })

  it('the label of the chip is what the user typed, and the violation carries it', () => {
    const v = forbiddenMotifConstraint(['AAUAAA'], 'forbidden-site', { AAUAAA: 'AAUAAA' }).violations(TOP)
    expect(v[0].detail).toBe('AAUAAA (AAUAAA)')
  })
})
