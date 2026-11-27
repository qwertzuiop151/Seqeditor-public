// What Copy writes from a block selected in the alignment panel (alignSelection.ts).
import { describe, expect, it } from 'vitest'
import { blockBetween, basesIn, constructRange, selectedBaseCount, selectionText } from './alignSelection'

const reference = 'ACGT---ACGTAC'
const rows = [
  { name: 'pDK590', seq: reference },
  { name: 'read 1', seq: 'ACGTGGGACG-AC' },
  { name: 'read 2', seq: '--GTGG-ACGTA-' },
]

describe('a block between two cells', () => {
  it('is the same whichever corner the drag starts from', () => {
    expect(blockBetween('k', { row: 2, col: 9 }, { row: 1, col: 3 })).toEqual({ key: 'k', r0: 1, r1: 2, c0: 3, c1: 9 })
    expect(blockBetween('k', { row: 1, col: 3 }, { row: 2, col: 9 })).toEqual({ key: 'k', r0: 1, r1: 2, c0: 3, c1: 9 })
  })
})

describe('the bases of a selection', () => {
  it('copies ONE row as a plain string of its bases, gap columns left out', () => {
    expect(selectionText(rows, { key: 'k', r0: 1, r1: 1, c0: 2, c1: 10 }, reference)).toBe('GTGGGACG')
    expect(basesIn(rows[2].seq, 0, 12)).toBe('GTGGACGTA')
  })
  it('copies the inserted bases of a read (columns the construct does not have)', () => {
    expect(selectionText(rows, { key: 'k', r0: 1, r1: 1, c0: 4, c1: 6 }, reference)).toBe('GGG')
  })
  it('copies several rows as FASTA, one record per row with bases, named with the construct range', () => {
    expect(selectionText(rows, { key: 'k', r0: 0, r1: 2, c0: 2, c1: 8 }, reference)).toBe(
      '>pDK590 3-6\nGTAC\n>read 1 3-6\nGTGGGAC\n>read 2 3-6\nGTGGAC',
    )
  })
  it('leaves out a row that has no base in the columns', () => {
    expect(selectionText(rows, { key: 'k', r0: 1, r1: 2, c0: 0, c1: 1 }, reference)).toBe('>read 1 1-2\nAC')
  })
  it('counts the bases it copies', () => {
    expect(selectedBaseCount(rows, { key: 'k', r0: 0, r1: 2, c0: 2, c1: 8 })).toBe(4 + 7 + 6)
  })
})

describe('construct positions of a column range', () => {
  it('reads them off the reference row, insertion columns skipped', () => {
    expect(constructRange(reference, 0, 12)).toEqual([1, 10])
    expect(constructRange(reference, 4, 8)).toEqual([5, 6])
    expect(constructRange(reference, 4, 6)).toBeNull()
  })
})
