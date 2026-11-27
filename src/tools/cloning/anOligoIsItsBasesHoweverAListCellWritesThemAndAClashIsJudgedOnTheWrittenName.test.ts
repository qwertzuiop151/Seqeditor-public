// An oligo of a list is its BASES, however the cell writes them, and "Add to oligo tables" judges a clash on the name an oligo is WRITTEN under (whole-app review stage 2, package 6: cc2-11, cui1-05, cui1-09).
//   cc2-11   a list cell written in blocks of ten or as 5'-...-3' was "named like another oligo" for the same oligo: nameConflicts compared the upper-cased text of the cell, Number oligos took away white space only.
//   cui1-09  three of five oligos that the app's own reader takes from a list (5'-..-3', "12 SEQ", U for T) got new numbers instead of their held names, and the writer then appended a second row.
//   cui1-05  the check tested "Primer 3", the writer was given "pDC200 Primer 3": a false refusal (the list holds "Primer 3" with another sequence, which is not written) and a clash that reached the writer
//            (the list holds "pDC200 Primer 3").
import { describe, expect, it } from 'vitest'
import type { Oligo } from '../../io/oligoMatch'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import type { OligoTableWrite } from '../../io/oligoTableWriteNative'
import { planOligoWrite } from '../../io/oligoTableWrite'
import { namesForNew } from './oligoNumbering'
import { addNewOligosToList } from './oligoListActions'
import { nameConflicts } from './primerNames'

const A = 'ACGTTGCAAGGCTTAACCGTACGTTAGC'
const blocksOfTen = (s: string) => s.match(/.{1,10}/g)!.join(' ')
const store = (name: string, oligos: Oligo[]): StoredOligoTable => ({ name, path: `C:\\lists\\${name}`, parse: { oligos, skipped: 0, sheetName: 'Sheet1' } })

describe('the same oligo, written four ways in a list cell', () => {
  const cells = [A, blocksOfTen(A), `5'-${A}-3'`, `12 ${A}`, A.replace(/T/g, 'U')]

  it('Number oligos recognises each as the oligo it holds and keeps its name', () => {
    for (const cell of cells) {
      const r = namesForNew([{ name: 'oDC002', sequence: cell }, { name: 'oDC003', sequence: 'GGGGGGGGGGCCCCCCCCCC' }], [{ sequence: A }], [])
      expect(r, cell).toEqual({ names: ['oDC002'], reused: 1 })
    }
  })

  it('no name clash for the same name and the same bases; another sequence is still one', () => {
    for (const cell of cells) expect(nameConflicts([{ name: 'oDC200', sequence: A }], [{ name: 'oDC200', sequence: cell }]).size, cell).toBe(0)
    const other = nameConflicts([{ name: 'oDC200', sequence: A }], [{ name: 'oDC200', sequence: `5'-${A.slice(0, -1)}A-3'` }])
    expect([...other.values()]).toEqual(["An oligo named 'oDC200' is in the oligo tables, with another sequence"])
  })

  it('the tooltip of the mark names the oligo as it is WRITTEN: the product name in front of a made-up number is part of it', () => {
    const written = 'pDC200 Primer 3'
    const clash = nameConflicts([{ name: written, sequence: A }], [{ name: written, sequence: `5'-${A.slice(0, -1)}A-3'` }])
    expect(clash.get(written)).toBe(`An oligo named '${written}' is in the oligo tables, with another sequence`)
    // the other reason a name is marked keeps its wording
    expect([...nameConflicts([{ name: 'Primer 1', sequence: A }, { name: 'primer 1', sequence: `${A.slice(0, -1)}A` }], []).values()]).toEqual(['Two of these oligos have this name'])
  })

  it('the writer takes a cell of the same bases as the oligo that is there: nothing appended, no conflict', () => {
    for (const cell of cells) {
      const plan = planOligoWrite([{ name: 'Sheet1', rows: [['Name', 'Sequence'], ['oDC200', cell]] }], [{ name: 'oDC200', sequence: A }])
      expect(plan.ok).toBe(true)
      if (!plan.ok) continue
      expect({ already: plan.already, conflicts: plan.conflicts.length, appended: plan.appended.length }, cell).toEqual({ already: ['oDC200'], conflicts: 0, appended: 0 })
    }
  })
})

describe('Add to oligo tables judges the names the oligos are written under', () => {
  const NEW: Oligo[] = [
    { name: 'pDC200 Primer 3', sequence: A },
    { name: 'pDC200 Primer 4', sequence: 'TTTTGGGGCCCCAAAATTTTGGCC' },
  ]
  const run = async (lists: StoredOligoTable[]) => {
    const written: string[][] = []
    const write = async (_e: StoredOligoTable, oligos: Oligo[]): Promise<OligoTableWrite> => {
      written.push(oligos.map((o) => o.name))
      return { kind: 'file', backup: 'x.bak', report: { filled: [], appended: oligos.map((o, i) => ({ name: o.name, row: 3 + i })), already: [], conflicts: [], sheet: 'Sheet1', nameColumn: 'A', seqColumn: 'B' } }
    }
    const message = await addNewOligosToList({ chosen: lists[0], refreshFiles: async () => lists, newOligos: NEW, write })
    return { written, message }
  }

  it('a list that holds "Primer 3" with another sequence is no clash: that name is not written', async () => {
    const { written, message } = await run([store('mine.xlsx', [{ name: 'Primer 3', sequence: 'GATTACAGATTACAGATTACAG' }])])
    expect(written).toEqual([['pDC200 Primer 3', 'pDC200 Primer 4']])
    expect(message.text).not.toMatch(/named like another oligo/)
  })

  it('a list that holds "pDC200 Primer 3" with another sequence is a clash, and nothing is written', async () => {
    const { written, message } = await run([store('mine.xlsx', [{ name: 'pDC200 Primer 3', sequence: 'GATTACAGATTACAGATTACAG' }])])
    expect(written).toEqual([])
    expect(message.text).toBe('Nothing was added: pDC200 Primer 3 is named like another oligo.')
  })

  it('another active list that holds the name with another sequence is a clash too', async () => {
    const { written, message } = await run([store('mine.xlsx', []), store('other.xlsx', [{ name: 'pDC200 Primer 4', sequence: 'GATTACAGATTACAGATTACAG' }])])
    expect(written).toEqual([])
    expect(message.text).toBe('Nothing was added: pDC200 Primer 4 is named like another oligo.')
  })

  it('the same oligo in a list cell with notation is no clash', async () => {
    const { written } = await run([store('mine.xlsx', [{ name: 'pDC200 Primer 3', sequence: `5'-${blocksOfTen(A)}-3'` }])])
    expect(written).toHaveLength(1)
  })
})
