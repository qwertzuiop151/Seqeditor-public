// The oligo-table reader: which sequence cells it takes, and whether it found the two columns at all.
//
// Whole-app review packet 3:
//   * io-oligo-lists-and-primer-annotation-02: a cell written as 5'-...-3' was skipped below 24 nt, because the six characters of the
//     notation counted against the share of bases, while the matcher (cleanBases) strips that notation and finds the oligo.
//   * io-oligo-lists-and-primer-annotation-07: a list with the two header columns and no oligo yet could not be told apart from a
//     file without the columns, so Add table said "columns not found" for a list it then stored as a valid target.
import { describe, expect, it } from 'vitest'
import { oligosOfSheets, parseOligoTable, rowsToOligos } from './oligoTable'
import { matchOligos } from './oligoMatch'

const N20 = 'ACGTTGCAAGCTTCGATCGA'

describe('a decorated sequence cell is read whatever the oligo length', () => {
  it("5'-<20-mer>-3' is read, as the matcher reads it", () => {
    const r = rowsToOligos([['Oligo Name', 'Sequence'], ['P1', `5'-${N20}-3'`]])
    expect(r.oligos.map((o) => o.name)).toEqual(['P1'])
    expect(r.unreadNames).toEqual([])
    expect(matchOligos(`GGGG${N20}GGGG`, false, r.oligos).hits).toHaveLength(1)
  })

  it('dashes between codons are read too', () => {
    const r = rowsToOligos([['Oligo Name', 'Sequence'], ['P2', 'ACG-TTG-CAA-GCT-TCG-ATC-GA']])
    expect(r.oligos.map((o) => o.name)).toEqual(['P2'])
  })

  it('controls: prose, too few bases and a modified oligo are still not oligos', () => {
    const r = rowsToOligos([
      ['Oligo Name', 'Sequence'],
      ['note', 'please fill in the sequence here'],
      ['short', "5'-ACGTACG-3'"],
      ['ribo', 'cgtcagtcagtcag-riboG-riboG-riboU-riboC'],
    ])
    expect(r.oligos).toEqual([])
    expect(r.unreadNames).toEqual(['note', 'short', 'ribo'])
  })
})

describe('whether the two columns were found', () => {
  it('a list with the header and no oligo yet: found, no oligos', () => {
    const p = parseOligoTable('new-list.csv', new TextEncoder().encode('Oligo Name,Sequence\n').buffer as ArrayBuffer)
    expect(p.oligos).toEqual([])
    expect(p.columnsFound).toBe(true)
  })

  it('a file without the columns: not found', () => {
    const p = parseOligoTable('notes.csv', new TextEncoder().encode('Date,Comment\n2026-11-22,hello\n').buffer as ArrayBuffer)
    expect(p.columnsFound).toBe(false)
  })

  it('a workbook: found on the sheet that has them, not found on one without', () => {
    expect(oligosOfSheets([{ name: 'own', rows: [['Oligo Name', 'Sequence']] }]).columnsFound).toBe(true)
    expect(oligosOfSheets([{ name: 'Sheet1', rows: [['Date', 'Comment']] }]).columnsFound).toBe(false)
  })
})
