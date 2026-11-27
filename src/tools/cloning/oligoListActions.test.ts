// The two buttons of the Oligos section of Custom cloning, RUN (tools/cloning/oligoListActions.ts). Until 12.11.2026 this chain lived in PlanResult.tsx and only the wording of
// its source was pinned. Here: the file is read first, a list that cannot be read stops both, the names are the next free numbers of what the file holds NOW, nothing is
// written while a name clashes, and only a list without a file gets the app's copy. The real lists, a real file and an independent reader are in
// dev/oligo-tables/oligo-numbering-end-to-end-gate.mjs.
import { describe, expect, it } from 'vitest'
import type { Oligo } from '../../io/oligoMatch'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import type { OligoTableWrite } from '../../io/oligoTableWriteNative'
import type { CloningPlan } from './cloningTypes'
import { addNewOligosToList, numberNewOligos, oligosOfPlan } from './oligoListActions'

const SEQ = (n: number) => `ACGTTGCA${'ACGT'.repeat((n % 4) + 2)}GG${'CT'.repeat(n % 7)}CC`
const list = (names: string[], extra: Partial<StoredOligoTable> = {}): StoredOligoTable => ({
  name: 'oDC_list.xlsx',
  path: 'C:\\lists\\oDC_list.xlsx',
  parse: { oligos: names.map((name, i) => ({ name, sequence: SEQ(i) })), skipped: 0, sheetName: 'Sheet1' },
  ...extra,
})
const planOf = (primers: Array<{ name: string; sequence: string; existing?: boolean }>) => ({ primers }) as unknown as CloningPlan
const NEW = [{ sequence: 'TTTTGGGGCCCCAAAATTTTGG' }, { sequence: 'GGGGAAAACCCCTTTTGGGGAA' }]

describe('oligosOfPlan', () => {
  it('an existing oligo and a named one keep their names; a planner number carries the product name in front', () => {
    const plan = planOf([
      { name: 'oJF12', sequence: 'A', existing: true },
      { name: 'oDC330', sequence: 'C' },
      { name: 'Primer 3', sequence: 'G' },
    ])
    expect(oligosOfPlan(plan, 'pDC150')).toEqual([
      { name: 'oJF12', sequence: 'A', existing: true },
      { name: 'oDC330', sequence: 'C', existing: false },
      { name: 'pDC150 Primer 3', sequence: 'G', existing: false },
    ])
  })
})

describe('Number oligos', () => {
  it('reads the file first and numbers after what it holds NOW, not after the entry the window had', async () => {
    const stale = list(['oDC001', 'oDC002'])
    const now = list(['oDC001', 'oDC002', 'oDC003', 'oDC004'])
    const renamed: Array<[string, string]> = []
    let reads = 0
    const m = await numberNewOligos({ chosen: stale, refreshFiles: async () => (reads++, [now]), newOligos: NEW, rename: (s, n) => renamed.push([s, n]) })
    expect(reads).toBe(1)
    expect(renamed).toEqual([
      [NEW[0].sequence, 'oDC005'],
      [NEW[1].sequence, 'oDC006'],
    ])
    expect(m).toEqual({ level: 'success', text: '2 oligos numbered: oDC005, oDC006.' })
  })

  it('names nothing and says why when the list could not be read', async () => {
    const renamed: string[] = []
    const unread = list([], { readError: 'The file is not at C:\\lists\\oDC_list.xlsx.' })
    const m = await numberNewOligos({ chosen: list(['oDC001']), refreshFiles: async () => [unread], newOligos: NEW, rename: (_s, n) => renamed.push(n) })
    expect(renamed).toEqual([])
    expect(m).toEqual({ level: 'warning', text: 'Nothing numbered. oDC_list.xlsx could not be read: The file is not at C:\\lists\\oDC_list.xlsx.' })
  })

  it('a number on a row the reader does not take as an oligo is taken (the oJF1500 row)', async () => {
    const now = list(['oDC001', 'oDC003'])
    now.parse.unreadNames = ['oDC002']
    const renamed: string[] = []
    await numberNewOligos({ chosen: now, refreshFiles: async () => [now], newOligos: NEW, rename: (_s, n) => renamed.push(n) })
    expect(renamed).toEqual(['oDC004', 'oDC005'])
  })

  it('an oligo the list holds keeps its name there, and the sentence says so', async () => {
    const now = list(['oDC001', 'oDC002'])
    const renamed: string[] = []
    const m = await numberNewOligos({ chosen: now, refreshFiles: async () => [now], newOligos: [{ sequence: SEQ(1).toLowerCase() }, NEW[0]], rename: (_s, n) => renamed.push(n) })
    expect(renamed).toEqual(['oDC002', 'oDC003'])
    expect(m.text).toBe('2 oligos numbered: oDC002, oDC003; 1 already in oDC_list.xlsx under that name.')
  })

  describe('the sentence it gives', () => {
    const now = list(['oDC001', 'oDC002'])
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ sequence: `GATTACAGATTACA${'C'.repeat(i + 2)}AAGGTT` }))
    const said = async (newOligos: { sequence: string }[]) => (await numberNewOligos({ chosen: now, refreshFiles: async () => [now], newOligos, rename: () => {} })).text

    it('says "1 oligo" for one oligo and "N oligos" for more', async () => {
      expect(await said(many(1))).toBe('1 oligo numbered: oDC003.')
      expect(await said(many(2))).toBe('2 oligos numbered: oDC003, oDC004.')
    })

    it('lists up to four names in full and, from five on, the first three and the last', async () => {
      expect(await said(many(4))).toBe('4 oligos numbered: oDC003, oDC004, oDC005, oDC006.')
      expect(await said(many(5))).toBe('5 oligos numbered: oDC003, oDC004, oDC005 … oDC007.')
      expect(await said(many(8))).toBe('8 oligos numbered: oDC003, oDC004, oDC005 … oDC010.')
    })

    it('says "these names" where two or more of the oligos are in the list already', async () => {
      const text = await said([{ sequence: SEQ(0) }, { sequence: SEQ(1).toLowerCase() }, many(1)[0]])
      expect(text).toBe('3 oligos numbered: oDC001, oDC002, oDC003; 2 already in oDC_list.xlsx under these names.')
    })
  })

  it('says so when no name of the list carries a number', async () => {
    const now = list(['forward', 'reverse'])
    const m = await numberNewOligos({ chosen: now, refreshFiles: async () => [now], newOligos: NEW, rename: () => {} })
    expect(m).toEqual({ level: 'warning', text: 'No oligo of oDC_list.xlsx has a name with a number.' })
  })
})

describe('Add to oligo tables', () => {
  const news: Oligo[] = [
    { name: 'oDC003', sequence: NEW[0].sequence },
    { name: 'oDC004', sequence: NEW[1].sequence },
  ]
  const plan = planOf(news)
  const wrote = (rows: number[]): OligoTableWrite => ({
    kind: 'file',
    backup: 'x.bak',
    report: { filled: [], appended: news.map((o, i) => ({ name: o.name, row: rows[i] })), already: [], conflicts: [], sheet: 'Sheet1', nameColumn: 'A', seqColumn: 'B' },
  })

  it('reads the file, writes the new oligos into the entry as it is now, and reads the file again', async () => {
    const now = list(['oDC001', 'oDC002'])
    const order: string[] = []
    const m = await addNewOligosToList({
      chosen: list(['oDC001']),
      refreshFiles: async () => (order.push('read'), [now]),
      primers: plan.primers,
      newOligos: news,
      write: async (entry, oligos) => {
        order.push('write')
        expect(entry).toBe(now)
        expect(oligos).toEqual(news)
        return wrote([4, 5])
      },
    })
    expect(order).toEqual(['read', 'write', 'read'])
    expect(m).toEqual({ level: 'success', text: '2 oligos written into oDC_list.xlsx (rows 4 to 5).' })
  })

  it('writes nothing while a name of the plan is held by another oligo of ANY active list, and leaves a switched-off list out of that', async () => {
    const own = list(['oDC001'])
    const other: StoredOligoTable = { name: 'old.xlsx', path: 'C:\\lists\\old.xlsx', parse: { oligos: [{ name: 'odc003', sequence: 'CCCCCCCCCCCCCCCCCCCC' }], skipped: 0 } }
    let writes = 0
    const run = (set: StoredOligoTable[]) => addNewOligosToList({ chosen: own, refreshFiles: async () => set, primers: plan.primers, newOligos: news, write: async () => (writes++, wrote([3, 4])) })
    expect(await run([own, other])).toEqual({ level: 'warning', text: 'Nothing was added: oDC003 is named like another oligo.' })
    expect(writes).toBe(0)
    expect((await run([own, { ...other, active: false }])).level).toBe('success')
    expect(writes).toBe(1)
  })

  it('writes nothing and says why when the list could not be read', async () => {
    let writes = 0
    const unread = list([], { readError: 'C:\\lists\\oDC_list.xlsx is held by another program.' })
    const m = await addNewOligosToList({ chosen: unread, refreshFiles: async () => [unread], primers: plan.primers, newOligos: news, write: async () => (writes++, wrote([3, 4])) })
    expect(writes).toBe(0)
    expect(m.text).toBe('Nothing was added. oDC_list.xlsx could not be read: C:\\lists\\oDC_list.xlsx is held by another program.')
  })

  it('a refused write is a refusal, with a path or without one: there is no copy of the app that takes the oligos instead (review 20.11.2026)', async () => {
    const refused: OligoTableWrite = { kind: 'none', why: 'oDC_list.xlsx cannot be written: it is write-protected or open in another program (not in the Excel running here).' }
    const run = (entry: StoredOligoTable) => addNewOligosToList({ chosen: entry, refreshFiles: async () => [entry], primers: plan.primers, newOligos: news, write: async () => refused })
    expect((await run(list(['oDC001']))).text).toMatch(/^Nothing was written\. /)
    expect((await run(list(['oDC001'], { path: undefined }))).text).toMatch(/^Nothing was written\. /)
  })

  it('does not read the file a second time after a write into the open workbook (the file has not changed)', async () => {
    const now = list(['oDC001'])
    let reads = 0
    const m = await addNewOligosToList({ chosen: now, refreshFiles: async () => (reads++, [now]), primers: plan.primers, newOligos: news, write: async () => ({ ...wrote([3, 4]), kind: 'workbook' }) as OligoTableWrite })
    expect(reads).toBe(1)
    expect(m.text).toMatch(/written into the open workbook oDC_list\.xlsx \(rows 3 to 4\)\. Not saved yet/)
  })
})

// 12.11.2026: a list that is open in Excel is numbered after what the open workbook holds, not after its saved file.
describe('a list that is open in Excel is what the open workbook holds', () => {
  const file = list(['oDC001', 'oDC002'])
  // the workbook holds two oligos more than the saved file: written by this app a minute ago and not saved, or typed by hand
  const workbook = { oligos: [...file.parse.oligos, { name: 'oDC003', sequence: 'CCCCGGGGAAAATTTTCCCCGG' }, { name: 'oDC004', sequence: 'AAAATTTTCCCCGGGGAAAATT' }], skipped: 0, unreadNames: ['oDC005'], sheetName: 'Sheet1' }

  it('Number oligos goes on after what Excel shows, not after the saved file', async () => {
    const renamed: string[] = []
    await numberNewOligos({ chosen: file, refreshFiles: async () => [file], newOligos: NEW, rename: (_s, n) => renamed.push(n), readOpen: async () => workbook })
    expect(renamed).toEqual(['oDC006', 'oDC007'])
    const fromFile: string[] = []
    await numberNewOligos({ chosen: file, refreshFiles: async () => [file], newOligos: NEW, rename: (_s, n) => fromFile.push(n), readOpen: async () => null })
    expect(fromFile).toEqual(['oDC003', 'oDC004']) // the control: closed, the file is the list
  })

  it('an oligo that is in the open workbook keeps its name there, saved or not (pressing the button again names nothing twice)', async () => {
    const renamed: string[] = []
    const m = await numberNewOligos({ chosen: file, refreshFiles: async () => [file], newOligos: [{ sequence: 'ccccggggaaaattttccccgg' }, NEW[0]], rename: (_s, n) => renamed.push(n), readOpen: async () => workbook })
    expect(renamed).toEqual(['oDC003', 'oDC006'])
    expect(m.text).toMatch(/1 already in oDC_list\.xlsx under that name/)
  })

  it('Add to oligo tables decides on the open workbook too: a name it holds with another sequence stops the write, and the writer gets the entry as Excel holds it', async () => {
    const plan = planOf([{ name: 'oDC003', sequence: NEW[0].sequence }])
    let writes = 0
    const m = await addNewOligosToList({ chosen: file, refreshFiles: async () => [file], primers: plan.primers, newOligos: [{ name: 'oDC003', sequence: NEW[0].sequence }], write: async () => (writes++, { kind: 'none', why: '' }), readOpen: async () => workbook })
    expect(m.text).toBe('Nothing was added: oDC003 is named like another oligo.')
    expect(writes).toBe(0)
    const ok = planOf([{ name: 'oDC006', sequence: NEW[0].sequence }])
    const got: StoredOligoTable[] = []
    await addNewOligosToList({ chosen: file, refreshFiles: async () => [file], primers: ok.primers, newOligos: [{ name: 'oDC006', sequence: NEW[0].sequence }], write: async (e) => (got.push(e), { kind: 'none', why: 'x' }), readOpen: async () => workbook })
    expect(got[0].parse).toBe(workbook)
    expect(got[0].path).toBe(file.path)
  })

  it('a folder entry is never asked for an open workbook', async () => {
    let asked = 0
    const folder: StoredOligoTable = { name: 'oDC_list.xlsx', parse: { oligos: [], skipped: 0 }, folder: { key: 'C:\\lists', tables: 1, skippedFiles: 0 } }
    await numberNewOligos({ chosen: file, refreshFiles: async () => [folder, file], newOligos: NEW, rename: () => {}, readOpen: async () => (asked++, null) })
    expect(asked).toBe(1) // the file entry of that name, once
  })
})

// Review 20.11.2026: a list that IS open in Excel and cannot be read from there is unreadable; the saved file lacks what is unsaved and is not taken instead (it was, in silence).
describe('a list that is open in Excel and cannot be read from there', () => {
  const file = list(['oDC001', 'oDC002'])
  const news: Oligo[] = [{ name: 'oDC003', sequence: NEW[0].sequence }]
  const plan = planOf(news)
  it('numbers nothing and says why, instead of numbering after the saved file', async () => {
    const renamed: string[] = []
    const m = await numberNewOligos({ chosen: file, refreshFiles: async () => [file], newOligos: NEW, rename: (_s, n) => renamed.push(n), readOpen: async () => 'Excel is busy.' })
    expect(renamed).toEqual([])
    expect(m).toEqual({ level: 'warning', text: 'Nothing numbered. oDC_list.xlsx could not be read: Excel is busy.' })
  })
  it('writes nothing and says why', async () => {
    let writes = 0
    const m = await addNewOligosToList({ chosen: file, refreshFiles: async () => [file], primers: plan.primers, newOligos: news, write: async () => (writes++, { kind: 'none', why: '' }), readOpen: async () => 'Excel is busy.' })
    expect(writes).toBe(0)
    expect(m.text).toBe('Nothing was added. oDC_list.xlsx could not be read: Excel is busy.')
  })
})
