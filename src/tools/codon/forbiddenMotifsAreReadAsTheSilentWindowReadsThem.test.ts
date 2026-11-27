// The motifs the Codon window must not leave in its result are read by the same reader as the sites the Silent mutations window removes (enzymes/motifSearch.ts findMotif): both strands,
// IUPAC codes, RNA as DNA, and EVERY occurrence. The expression that the constraint carried before found no occurrence that started inside another one ("AAAA" once in "AAAAA"), so a
// second site that overlapped the first stayed in the result and was not repaired.
import { describe, expect, it } from 'vitest'
import { findMotif } from '../../enzymes/motifSearch'
import { forbiddenMotifConstraint } from './constraints'

const starts = (dna: string, motifs: string[]) => forbiddenMotifConstraint(motifs).violations(dna).map((v) => v.start).sort((a, b) => a - b)

describe('findMotif', () => {
  it('finds occurrences that overlap, where a plain global expression finds the first only', () => {
    expect(findMotif('AAAAA', 'AAAA').map((h) => h.start)).toEqual([0, 1])
    expect(findMotif('GAGAGAG', 'GAGAG').map((h) => h.start)).toEqual([0, 2])
  })

  it('reads the bottom strand: GGTCTC on the top strand, GAGACC for its reverse complement', () => {
    expect(findMotif('AAGGTCTCAA', 'GGTCTC')).toEqual([{ start: 2, end: 7, strand: '+' }])
    expect(findMotif('AAGAGACCAA', 'GGTCTC')).toEqual([{ start: 2, end: 7, strand: '-' }])
  })
})

describe('the forbidden motifs of the Codon window', () => {
  it('count every occurrence, the overlapping ones too', () => {
    expect(starts('CAAAAAC', ['AAAA'])).toEqual([1, 2])
    expect(starts('GAGAGAG', ['GAGAG'])).toEqual([0, 2])
  })

  it('read an ambiguity code and the opposite strand', () => {
    expect(starts('TTGGACCTT', ['GGNCC'])).toEqual([2]) // GGNCC is its own reverse complement: one reading
    expect(starts('AAGAGACCAA', ['GGTCTC'])).toEqual([2]) // only the bottom strand holds it
  })

  it('name a window once, though it reads on both strands (GGNN and its reverse complement NNCC both match GGCC)', () => {
    expect(findMotif('TTGGCCTT', 'GGNN').map((h) => [h.start, h.strand])).toEqual([[2, '+'], [2, '-']])
    expect(starts('TTGGCCTT', ['GGNN'])).toEqual([2])
  })

  it('read a motif written as RNA as DNA, and keep the label under the key as it was typed', () => {
    const [v] = forbiddenMotifConstraint(['AAUAAA'], 'forbidden-site', { AAUAAA: 'polyA signal' }).violations('CCAATAAACC')
    expect(v).toMatchObject({ kind: 'forbidden-site', start: 2, end: 8, detail: 'polyA signal (AAUAAA)' })
  })

  it('end an occurrence after its last base, as the other constraints end theirs', () => {
    const [v] = forbiddenMotifConstraint(['GGATCC']).violations('AAGGATCCAA')
    expect([v.start, v.end]).toEqual([2, 8])
  })

  it('say the same as findMotif on random sequences and motifs (a base is read once per motif, whichever strand finds it)', () => {
    let a = 1234567
    const rnd = () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) >> 8) / (0x7fffffff >> 8)
    const base = () => 'ACGT'[Math.floor(rnd() * 4)]
    const motifs = ['GGATCC', 'GGTCTC', 'AAGCTT', 'GAATTC', 'GGNCC', 'CCWGG', 'AATAAA']
    for (let trial = 0; trial < 60; trial++) {
      const dna = Array.from({ length: 200 }, base).join('')
      for (const m of motifs) {
        const want = [...new Set(findMotif(dna, m).map((h) => h.start))].sort((x, y) => x - y)
        expect(starts(dna, [m]), `${m} in ${dna}`).toEqual(want)
      }
    }
  })
})
