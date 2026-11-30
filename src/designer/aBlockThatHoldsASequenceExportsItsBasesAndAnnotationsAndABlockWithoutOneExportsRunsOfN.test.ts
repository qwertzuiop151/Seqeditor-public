// Issue #219 (29.11.2026): Export GenBank writes the map "with what one has". A block that holds a sequence writes its bases and the annotations of its
// source that lie in it (placed at the block's position, mirrored where the block is reversed, a project rule); a block without one writes a run of N as long as
// the Designer counts its width (N_PER_UNIT per unit, at least one). EVERY block is still one feature with its own name.
// The expected bases and positions below are worked out by hand from the stretches written here, not taken from the code under test; the reverse complement of the
// reversed block is checked against a map of its own (`rc` of cloningTestSequences) AND against the literal.
import { describe, expect, it } from 'vitest'
import { rc } from '../tools/cloning/cloningTestSequences'
import type { PartAnnotation } from '../tools/cloning/partAnnotations'
import { designToSkeletonSequence, N_PER_UNIT } from './designFile'
import { fillBox, makeBox } from './designModel'
import { blockPartOf } from './blockPart'
import type { Design } from './designTypes'

const ann = (a: Partial<PartAnnotation> & Pick<PartAnnotation, 'name' | 'start' | 'end'>): PartAnnotation => ({ type: 'misc_feature', strand: 1, qualifiers: {}, ...a })

// block 1, 12 bp: ATGGCCTTAAGG. Features: cds 0-8 (partial: it goes on past the right end), a primer on 9-11 on the reverse strand, a joined feature over 0-11 of two exons 0-2 and 6-8
const P1 = 'ATGGCCTTAAGG'
// block 3, 10 bp: GGATCCTTTA, used reversed: TAAAGGATCC. Features: x 6-9 (forward), a joined feature 1-7 of two exons 1-2 and 5-7 (forward)
const P3 = 'GGATCCTTTA'

function design(): Design {
  const part1 = blockPartOf(
    {
      name: 'src',
      sequence: P1,
      source: 'src: 1-12',
      annotations: [
        ann({ name: 'cds', type: 'CDS', start: 0, end: 8, clipped: true, clippedEnd: true, fullLength: 30 }),
        ann({ name: 'pb', type: 'primer_bind', start: 9, end: 11, strand: -1 }),
        ann({ name: 'ex', type: 'mRNA', start: 0, end: 11, locations: [{ start: 0, end: 2 }, { start: 6, end: 8 }] }),
      ],
    },
    'Prrn',
  )
  const part3 = blockPartOf(
    {
      name: 'src',
      sequence: P3,
      source: 'src: 20-29',
      annotations: [ann({ name: 'x', start: 6, end: 9 }), ann({ name: 'jx', type: 'CDS', start: 1, end: 7, locations: [{ start: 1, end: 2 }, { start: 5, end: 7 }] })],
    },
    undefined,
  )
  let d: Design = {
    designVersion: 1,
    title: 'plan',
    boxes: [makeBox({ id: 'b1', name: 'Promoter', length: 120, type: 'promoter' }), makeBox({ id: 'b2', name: 'Linker', length: 20 }), makeBox({ id: 'b3', name: 'Terminator', length: 90, direction: 'reverse' })],
  }
  d = fillBox(d, 'b1', part1)
  d = fillBox(d, 'b3', part3)
  return d
}

describe('Export GenBank of a design whose blocks hold sequences', () => {
  const sk = designToSkeletonSequence(design())
  const by = (name: string) => sk.features.find((f) => f.name === name)!

  it('the sequence is the bases of the filled blocks and a run of N for the empty one, in design order', () => {
    expect(rc(P3)).toBe('TAAAGGATCC') // the map of the test and the literal worked out by hand agree
    // the empty block is 20 units wide: 20 N (N_PER_UNIT = 1). The filled blocks are as long as their sequence, whatever their width on screen.
    expect(N_PER_UNIT).toBe(1)
    expect(sk.sequence).toBe('ATGGCCTTAAGG' + 'N'.repeat(20) + 'TAAAGGATCC')
    expect(sk.sequence.length).toBe(42)
  })

  it('every block is one feature with its own name over its own stretch; the block of a reversed part reads on the minus strand', () => {
    expect(by('Promoter')).toMatchObject({ type: 'promoter', start: 0, end: 11, strand: 1 })
    expect(by('Linker')).toMatchObject({ type: 'misc_feature', start: 12, end: 31, strand: 1 })
    expect(by('Terminator')).toMatchObject({ type: 'misc_feature', start: 32, end: 41, strand: -1 })
  })

  it('the block names its source in a note; a block without a sequence has none', () => {
    expect(by('Promoter').notes.note).toEqual(['Sequence from src: 1-12'])
    expect(by('Terminator').notes.note).toEqual(['Sequence from src: 20-29'])
    expect(by('Linker').notes).toEqual({})
  })

  it('the annotations of the source stand at the block, a feature that was cut is marked as in every product, a primer keeps its strand', () => {
    expect(by('cds>')).toMatchObject({ type: 'CDS', start: 0, end: 8, strand: 1 })
    expect(by('cds>').notes.note).toEqual(['Partial annotation: 9 of 30 bp are in this part; the original continues past its right end.'])
    expect(by('pb')).toMatchObject({ type: 'primer_bind', start: 9, end: 11, strand: -1 })
    expect(by('ex')).toMatchObject({ start: 0, end: 11, locations: [{ start: 0, end: 2 }, { start: 6, end: 8 }] })
  })

  it('the annotations of a reversed block are mirrored with its bases: positions, strand and the exons of a joined feature', () => {
    // part length 10: x 6-9 becomes 10-1-9 = 0 to 10-1-6 = 3, on the minus strand, at the block's start 32
    expect(by('x')).toMatchObject({ start: 32, end: 35, strand: -1 })
    // jx 1-7 with exons 1-2 and 5-7 becomes 2-8 with exons 2-4 and 7-8, at 32
    expect(by('jx')).toMatchObject({ start: 34, end: 40, strand: -1, locations: [{ start: 34, end: 36 }, { start: 39, end: 40 }] })
    // and the bases under x are the reverse strand of the part's bases 6-9 (TTTA), which is TAAA
    expect(sk.sequence.slice(32, 36)).toBe('TAAA')
    expect(sk.sequence.slice(32, 36)).toBe(rc(P3.slice(6, 10)))
  })

  it('no feature of the design reaches outside the sequence, and every block feature has its own colour while a carried annotation has none', () => {
    for (const f of sk.features) {
      expect(f.start).toBeGreaterThanOrEqual(0)
      expect(f.end).toBeLessThan(sk.sequence.length)
      expect(f.start).toBeLessThanOrEqual(f.end)
    }
    expect(by('Promoter').color).toBeTruthy()
    expect(by('pb').color).toBeUndefined()
  })

  it('a design without any sequence still writes one run of N per block, as long as the widths count (the export before issue #219)', () => {
    const blank: Design = { designVersion: 1, title: 'blank', boxes: [makeBox({ id: 'a', name: 'A', length: 120 }), makeBox({ id: 'b', name: 'B', length: 20 })] }
    const s = designToSkeletonSequence(blank)
    expect(s.sequence).toBe('N'.repeat(140))
    expect(s.features.map((f) => [f.name, f.start, f.end])).toEqual([['A', 0, 119], ['B', 120, 139]])
  })
})
