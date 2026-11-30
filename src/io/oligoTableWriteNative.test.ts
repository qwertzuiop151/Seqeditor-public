// The flow behind "Add to oligo tables" (io/oligoTableWriteNative.ts), with a stand-in for the desktop bridge: a closed file is patched, replaced and READ BACK; a file Excel holds
// is written through the running Excel; every failure comes back as a sentence, never as an exception (03.11.2026).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import type { StoredOligoTable } from './oligoTableStore'
import { EXCEL_BUSY, describeOligoWrite, gridsOfOpenWorkbook, readListFromOpenWorkbook, writeOligosIntoTable, type OpenWorkbookAnswer, type OpenWorkbookList } from './oligoTableWriteNative'
import type { CellGuard, CellWrite } from './oligoTableWrite'

const SEQ = (n: number) => `ACGTTGCA${'ACGT'.repeat(n % 4 + 2)}GGCC`
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
function workbook(first = SEQ(1)): Uint8Array {
  const sst = `<sst ${NS}><si><t>Oligo Name</t></si><si><t>Sequence</t></si><si><t>oDC001</t></si><si><t>oDC002</t></si></sst>`
  const sheet = `<worksheet ${NS}><dimension ref="A1:B3"/><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="inlineStr"><is><t>${first}</t></is></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" s="4"/></row></sheetData></worksheet>`
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(`<workbook ${NS}><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(sst),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  })
}

const PATH = 'C:\\lists\\oDC_list.xlsx'
const entry: StoredOligoTable = { name: 'oDC_list.xlsx', path: PATH, parse: { oligos: [{ name: 'oDC001', sequence: SEQ(1) }], skipped: 1, sheetName: 'Sheet1' } }
const oligos = [{ name: 'oDC002', sequence: SEQ(2) }]

interface Calls { writeFile: Array<{ path: string; bytes: Uint8Array }>; writeOpen: Array<{ path: string; sheet: string; writes: CellWrite[]; guards: CellGuard[] }> }
let disk: Uint8Array
let calls: Calls
let state: 'closed' | 'locked' | 'missing'
let persist: boolean
let openAnswer: OpenWorkbookAnswer | null
// a stand-in for the running Excel: the workbook it has open, as the rows of its one sheet from A1 (what Read-Sheets hands over), changed by the cells the plan sets
let excel: { state: 'read' | 'no-excel' | 'not-open' | 'busy'; rows: string[][] }
let failWrite: string | null

beforeEach(() => {
  disk = workbook()
  calls = { writeFile: [], writeOpen: [] }
  state = 'closed'
  persist = true
  failWrite = null
  openAnswer = null
  excel = { state: 'no-excel', rows: [] }
  ;(globalThis as unknown as { window: unknown }).window = {
    seqEditorNative: {
      readFile: async (_dir: string, name: string) => ({ name, data: disk.buffer.slice(disk.byteOffset, disk.byteOffset + disk.byteLength), path: PATH }),
      oligoTableState: async () => state,
      oligoTableWriteFile: async (path: string, bytes: Uint8Array) => {
        if (failWrite) throw new Error(failWrite)
        calls.writeFile.push({ path, bytes })
        if (persist) disk = bytes
        return { backup: 'C:\\app\\oligo-table-backups\\x.bak' }
      },
      oligoTableReadOpen: async (): Promise<OpenWorkbookList> =>
        excel.state === 'read' ? { state: 'read', sheets: [{ name: 'Sheet1', top: 1, left: 1, rows: excel.rows.map((r) => [...r]) }], saved: false } : { state: excel.state },
      oligoTableWriteOpen: async (path: string, sheet: string, writes: CellWrite[], guards: CellGuard[]): Promise<OpenWorkbookAnswer> => {
        calls.writeOpen.push({ path, sheet, writes, guards })
        if (openAnswer) return openAnswer
        if (excel.state !== 'read') return { state: excel.state }
        for (const w of writes) if ((excel.rows[w.row - 1]?.[w.col] ?? '') !== w.expect) return { state: 'changed', message: `cell ${w.row}` }
        for (const w of writes) {
          while (excel.rows.length < w.row) excel.rows.push([])
          excel.rows[w.row - 1][w.col] = w.text
        }
        return { state: 'written', saved: false }
      },
    },
  }
})
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window
})

describe('a closed file', () => {
  it('is patched, replaced, and read back: the oligo is on the row that carried its name', async () => {
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r.kind).toBe('file')
    if (r.kind !== 'file') return
    expect(r.report.filled).toEqual([{ name: 'oDC002', row: 3 }])
    expect(r.backup).toBe('C:\\app\\oligo-table-backups\\x.bak')
    expect(calls.writeFile.length).toBe(1)
    expect(calls.writeFile[0].path).toBe(PATH)
    expect(calls.writeOpen.length).toBe(0)
  })

  it('says so when reading the file back does not show the oligo (the write did not take)', async () => {
    persist = false
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r.kind).toBe('none')
    expect(r.kind === 'none' && r.why).toMatch(/reading it back did not show oDC002/)
    // 12.11.2026: the file is put back as it was read (a second write, of the bytes that were read), instead of leaving it to the user to fetch the backup
    expect(r.kind === 'none' && r.why).toMatch(/it was put back as it was/)
    expect(calls.writeFile.length).toBe(2)
    expect(calls.writeFile[1].bytes).toEqual(disk) // the bytes that were read
  })

  it('puts the file back when reading it back shows that an oligo it held before is gone or changed (12.11.2026: the check used to look only for the written names)', async () => {
    // a writer that damages another row: here the bridge stores a file in which oDC001 lost its sequence
    const original = disk
    const damaged = workbook('TTTTTTTTTTTTTTTTTTTTTTTT')
    const bridge = (globalThis as unknown as { window: { seqEditorNative: { oligoTableWriteFile: (p: string, b: Uint8Array) => Promise<{ backup: string }> } } }).window.seqEditorNative
    const real = bridge.oligoTableWriteFile
    let first = true
    bridge.oligoTableWriteFile = async (p, b) => {
      if (!first) return real(p, b)
      first = false
      const res = await real(p, b)
      const { patchXlsxOligos } = await import('./oligoTableWrite')
      const again = patchXlsxOligos(damaged, oligos)
      if (again.ok) disk = again.bytes
      return res
    }
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r.kind).toBe('none')
    expect(r.kind === 'none' && r.why).toMatch(/reading it back showed oDC001 changed or moved; it was put back as it was/)
    expect(disk).toEqual(original) // the list is what it was before the button was pressed
  })

  it('says where the previous version is when putting it back fails too', async () => {
    persist = false
    const bridge = (globalThis as unknown as { window: { seqEditorNative: { oligoTableWriteFile: (p: string, b: Uint8Array) => Promise<{ backup: string }> } } }).window.seqEditorNative
    const real = bridge.oligoTableWriteFile
    let n = 0
    bridge.oligoTableWriteFile = async (p, b) => {
      if (++n > 1) throw new Error('EBUSY')
      return real(p, b)
    }
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r.kind === 'none' && r.why).toMatch(/reading it back did not show oDC002\. The previous version is kept at C:\\app\\oligo-table-backups\\x\.bak/)
  })

  it('writes nothing when the file has the oligos already (and the file is not touched)', async () => {
    const first = await writeOligosIntoTable(entry, oligos)
    expect(first.kind).toBe('file')
    calls.writeFile.length = 0
    const again = await writeOligosIntoTable(entry, oligos)
    expect(again.kind === 'file' && again.report.already).toEqual(['oDC002'])
    expect(calls.writeFile.length).toBe(0)
  })

  it('turns a failed replace into a sentence', async () => {
    failWrite = 'EPERM: operation not permitted, rename'
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r).toEqual({ kind: 'none', why: 'The file could not be written: EPERM: operation not permitted, rename' })
  })
})

describe('a file Excel holds', () => {
  const held = () => [['Oligo Name', 'Sequence'], ['oDC001', SEQ(1)], ['oDC002', ''], ['oDC005', SEQ(5)]] // the open workbook: one oligo more than the saved file, unsaved

  it('is written through the running Excel by the plan made from the OPEN workbook, and read back', async () => {
    state = 'locked'
    excel = { state: 'read', rows: held() }
    const r = await writeOligosIntoTable(entry, [...oligos, { name: 'oDC006', sequence: SEQ(6) }])
    expect(r.kind).toBe('workbook')
    if (r.kind !== 'workbook') return
    expect(r.report.filled).toEqual([{ name: 'oDC002', row: 3 }])
    expect(r.report.appended).toEqual([{ name: 'oDC006', row: 5 }]) // below the row the open workbook uses last (the saved file ends one row earlier)
    expect(calls.writeOpen).toHaveLength(1)
    expect(calls.writeOpen[0].sheet).toBe('Sheet1')
    expect(calls.writeOpen[0].guards).toEqual([{ row: 3, col: 0, text: 'oDC002' }]) // the name beside a filled sequence must still be there
    expect(excel.rows[2][1]).toBe(SEQ(2))
    expect(excel.rows[4]).toEqual(['oDC006', SEQ(6)])
    expect(calls.writeFile.length).toBe(0) // a locked file is never replaced
  })

  it('an oligo the open workbook holds already is not written again', async () => {
    state = 'locked'
    excel = { state: 'read', rows: held() }
    const r = await writeOligosIntoTable(entry, [{ name: 'oDC005', sequence: SEQ(5).toLowerCase() }])
    expect(r.kind === 'workbook' && r.report.already).toEqual(['oDC005'])
    expect(calls.writeOpen).toHaveLength(0)
  })

  it('reports Excel not running or the file not open in it, Excel busy, Excel refusing, and a workbook changed meanwhile', async () => {
    state = 'locked'
    const none = await writeOligosIntoTable(entry, oligos)
    // only the refusal to open the file for writing was observed: the sentence names both things that refuse it and advises nothing (12.11.2026)
    expect(none.kind === 'none' && none.why).toBe('oDC_list.xlsx cannot be written: it is write-protected or open in another program (not in the Excel running here).')
    excel = { state: 'not-open', rows: [] }
    expect((await writeOligosIntoTable(entry, oligos)).kind).toBe('none')
    excel = { state: 'busy', rows: [] }
    expect(await writeOligosIntoTable(entry, oligos)).toEqual({ kind: 'none', why: EXCEL_BUSY })
    excel = { state: 'read', rows: held() }
    openAnswer = { state: 'error', message: 'Exception from HRESULT: 0x800A03EC' }
    const err = await writeOligosIntoTable(entry, oligos)
    expect(err.kind === 'none' && err.why).toBe('Excel refused the write: Exception from HRESULT: 0x800A03EC')
    openAnswer = { state: 'changed', message: 'Cell B3 holds "x" now.' }
    const changed = await writeOligosIntoTable(entry, oligos)
    expect(changed.kind === 'none' && changed.why).toBe('The open workbook changed while the oligos were being placed (Cell B3 holds "x" now.); nothing was written. Pressing again places them anew.')
  })

  it('says so when reading the workbook back does not show what was set', async () => {
    state = 'locked'
    excel = { state: 'read', rows: held() }
    openAnswer = { state: 'written' } // Excel says written, but the cells did not change
    const r = await writeOligosIntoTable(entry, oligos)
    expect(r.kind === 'none' && r.why).toMatch(/^The cells were set in the open workbook oDC_list\.xlsx, but reading it back did not show oDC002\. It is not saved/)
  })
})

describe('the cells of an open workbook as a grid', () => {
  it('is padded to where the used cells start, and a one-row range that arrives flattened is one row', () => {
    expect(gridsOfOpenWorkbook([{ name: 'S', top: 3, left: 2, rows: [['Oligo Name', 'Sequence'], ['o1', 'ACGT']] }])).toEqual([{ name: 'S', rows: [[], [], ['', 'Oligo Name', 'Sequence'], ['', 'o1', 'ACGT']] }])
    expect(gridsOfOpenWorkbook({ name: 'S', top: 1, left: 1, rows: ['a', 'b'] })).toEqual([{ name: 'S', rows: [['a', 'b']] }])
  })
})

describe('what cannot be written comes back as a sentence', () => {
  it('no desktop bridge, no stored path, not an .xlsx, a file that is gone', async () => {
    state = 'missing'
    expect((await writeOligosIntoTable(entry, oligos)).kind === 'none').toBe(true)
    expect(await writeOligosIntoTable({ ...entry, path: undefined }, oligos)).toEqual({ kind: 'none', why: 'oDC_list.xlsx has no stored file path; adding the file again once enables writing into it.' })
    expect(await writeOligosIntoTable({ ...entry, path: 'C:\\lists\\x.csv' }, oligos)).toEqual({ kind: 'none', why: 'Only .xlsx tables are written into.' })
    delete (globalThis as unknown as { window?: unknown }).window
    expect(await writeOligosIntoTable(entry, oligos)).toEqual({ kind: 'none', why: 'Writing into a file needs the desktop app.' })
  })
})

describe('the sentence for the toast', () => {
  const rep = (over: object) => ({ sheet: 'Sheet1', filled: [], appended: [], already: [], conflicts: [], nameColumn: 'C', seqColumn: 'D', ...over })
  const f = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `oDC${200 + i}`, row: 205 + i }))

  it('a file write names the rows', () => {
    expect(describeOligoWrite({ kind: 'file', report: rep({ filled: f(4) }), backup: null }, 'oDC_oligo_list_neu1.xlsx')).toEqual({ level: 'success', text: '4 oligos written into oDC_oligo_list_neu1.xlsx (rows 205 to 208).' })
    expect(describeOligoWrite({ kind: 'file', report: rep({ filled: f(1) }), backup: null }, 'a.xlsx').text).toBe('1 oligo written into a.xlsx (row 205).')
  })

  it('a write into the open workbook says that it is not saved', () => {
    const d = describeOligoWrite({ kind: 'workbook', report: rep({ filled: f(2) }) }, 'a.xlsx')
    expect(d.level).toBe('success')
    expect(d.text).toBe('2 oligos written into the open workbook a.xlsx (rows 205 to 206). Not saved yet: save the workbook in Excel.')
  })

  it('names what was in the file already and what was left as it is', () => {
    const d = describeOligoWrite({ kind: 'file', report: rep({ filled: f(1), already: ['oDC1', 'oDC2'], conflicts: [{ name: 'oDC9', row: 9 }] }), backup: null }, 'a.xlsx')
    expect(d.text).toBe('1 oligo written into a.xlsx (row 205); 2 oligos are in the file already; oDC9 left as it is: the file has that name with another sequence.')
  })

  it('nothing to write: everything there already is information, a conflict is a warning', () => {
    expect(describeOligoWrite({ kind: 'file', report: rep({ already: ['x'] }), backup: null }, 'a.xlsx')).toEqual({ level: 'info', text: 'These oligos are in a.xlsx already.' })
    expect(describeOligoWrite({ kind: 'file', report: rep({ conflicts: [{ name: 'oDC9', row: 9 }] }), backup: null }, 'a.xlsx').level).toBe('warning')
  })

  it('a failure says that nothing was written, and why (the file is the truth: the app keeps no copy of its own)', () => {
    expect(describeOligoWrite({ kind: 'none', why: 'Only .xlsx tables are written into.' }, 'a.csv')).toEqual({ level: 'warning', text: 'Nothing was written. Only .xlsx tables are written into.' })
  })

  // INVERTED 20.11.2026: there is no list in the app that takes the oligos instead of the file, so a refusal never says "added in SeqEditor only"
  it('a list that has no file behind it gets nothing either, and the sentence says so', () => {
    expect(describeOligoWrite({ kind: 'none', why: 'a.xlsx has no stored file path.' }, 'a.xlsx')).toEqual({ level: 'warning', text: 'Nothing was written. a.xlsx has no stored file path.' })
  })

  it('has no dash and no second-person pronoun (the UI text rules)', () => {
    const texts = [
      describeOligoWrite({ kind: 'workbook', report: rep({ filled: f(2), conflicts: [{ name: 'oDC9', row: 9 }] }) }, 'a.xlsx').text,
      describeOligoWrite({ kind: 'none', why: 'Writing into a file needs the desktop app.' }, 'a').text,
    ]
    for (const t of texts) {
      expect(t).not.toMatch(/[\u2013\u2014]/)
      expect(t).not.toMatch(/\b(you|your)\b/i)
    }
  })
})

// 12.11.2026: if it is open, the open one. A list whose file is open in the running Excel is read from the open workbook, saved or not.
describe('the list as the running Excel holds it', () => {
  const withReader = (answer: OpenWorkbookList | (() => never)) => {
    const asked: string[] = []
    const bridge = (globalThis as unknown as { window: { seqEditorNative: Record<string, unknown> } }).window.seqEditorNative
    bridge.oligoTableReadOpen = async (path: string) => {
      asked.push(path)
      return typeof answer === 'function' ? answer() : answer
    }
    return asked
  }
  const rows = [
    ['Oligo Name', 'Sequence'],
    ['oDC001', SEQ(1)],
    ['oDC002', ''], // reserved
    ['oDC003', 'cgtcattagtagctcagagc-riboG-riboG-riboG'], // a sequence that is not plain DNA
    ['', ''],
    ['oDC004', ` ${SEQ(4).toLowerCase()} `], // typed by hand, not saved
  ]
  const sheets = [{ name: 'Notes', top: 1, left: 1, rows: [['just text']] }, { name: 'Sheet1', top: 1, left: 1, rows }]

  it('a closed file is not asked for: the file is the list', async () => {
    const asked = withReader({ state: 'read', sheets })
    expect(await readListFromOpenWorkbook(entry)).toBeNull()
    expect(asked).toEqual([])
  })

  it('a file open in Excel gives the cells of the workbook, read like a file (same sheet choice, same rows): oligos, and the names of filled rows that are not oligos', async () => {
    state = 'locked'
    const asked = withReader({ state: 'read', sheets, saved: false })
    const parse = await readListFromOpenWorkbook(entry)
    expect(asked).toEqual([PATH])
    if (!parse || typeof parse === 'string') throw new Error(String(parse))
    expect(parse.oligos).toEqual([
      { name: 'oDC001', sequence: SEQ(1) },
      { name: 'oDC004', sequence: SEQ(4).toLowerCase() },
    ])
    expect(parse.unreadNames).toEqual(['oDC003'])
    expect(parse.sheetName).toBe('Sheet1')
  })

  it('held by something that is not the running Excel: null, the file is the list', async () => {
    state = 'locked'
    withReader({ state: 'not-open' })
    expect(await readListFromOpenWorkbook(entry)).toBeNull()
    withReader({ state: 'no-excel' })
    expect(await readListFromOpenWorkbook(entry)).toBeNull()
  })

  // INVERTED 20.11.2026 (review of everything Excel): these were "null, the file is the list", which numbered after the saved file while the open workbook held more
  it('open in the running Excel but not readable from there (busy, refused, no answer): the reason, never the saved file', async () => {
    state = 'locked'
    withReader({ state: 'busy' })
    expect(await readListFromOpenWorkbook(entry)).toBe(EXCEL_BUSY)
    withReader({ state: 'error', message: 'Call was rejected by callee.' })
    expect(await readListFromOpenWorkbook(entry)).toBe('the table is open in Excel and could not be read from there: Call was rejected by callee.')
    withReader(() => {
      throw new Error('Excel did not answer.')
    })
    expect(await readListFromOpenWorkbook(entry)).toBe('the table is open in Excel and could not be read from there: Excel did not answer.')
  })

  it('a list without a path, a list that is not .xlsx, and an app without the channel are not asked', async () => {
    state = 'locked'
    const asked = withReader({ state: 'read', sheets })
    expect(await readListFromOpenWorkbook({ ...entry, path: undefined })).toBeNull()
    expect(await readListFromOpenWorkbook({ ...entry, path: 'C:\\lists\\oligos.csv' })).toBeNull()
    expect(asked).toEqual([])
    delete (globalThis as unknown as { window: { seqEditorNative: Record<string, unknown> } }).window.seqEditorNative.oligoTableReadOpen
    expect(await readListFromOpenWorkbook(entry)).toBeNull()
  })
})
