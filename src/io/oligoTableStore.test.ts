// The on/off switch and the identity of an oligo source (2026-10-11): a table stored before the
// switch existed carries no flag and must count as ON, and a folder must never share an identity
// with a file of the same name.
// And what is STORED (10.11.2026, issue #196): of a list that is a FILE only its source, never its oligos (the inverted assertions are below).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forStorage, isOligoSourceActive, loadStoredOligoTables, oligoSourceId, saveStoredOligoTables, type StoredOligoTable } from './oligoTableStore'

const parse = { oligos: [], skipped: 0 }

describe('oligo sources', () => {
  it('counts a table without a flag as on, and honours an explicit off', () => {
    expect(isOligoSourceActive({ name: 'a.xlsx', parse })).toBe(true)
    expect(isOligoSourceActive({ name: 'a.xlsx', parse, active: false })).toBe(false)
  })
  it('keeps a folder and a file of the same name apart', () => {
    const file: StoredOligoTable = { name: 'Oligos', parse }
    const folder: StoredOligoTable = { name: 'Oligos', parse, folder: { key: 'Z:\lab\Oligos', tables: 3, skippedFiles: 1 } }
    expect(oligoSourceId(file)).not.toBe(oligoSourceId(folder))
  })
})

const KEY = 'seqeditor.annotatePrimers.tables.v1'
const oligos = [{ name: 'oDC001', sequence: 'ACGTACGTACGTACGT' }]
/** A localStorage of its own for one test; `data` is what is stored under the key. */
function stubStorage(initial?: unknown) {
  const data = new Map<string, string>()
  if (initial !== undefined) data.set(KEY, JSON.stringify(initial))
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) })
  return data
}
afterEach(() => vi.unstubAllGlobals())

describe('what is stored of a list (issue #196: no stored copy of a file)', () => {
  const file: StoredOligoTable = { name: 'oDC.xlsx', path: 'D:/oDC.xlsx', active: false, parse: { oligos, skipped: 3, sheetName: 'Sheet1' } }
  const folder: StoredOligoTable = { name: 'Lab', parse: { oligos, skipped: 0 }, folder: { key: 'W:/lab', tables: 2, skippedFiles: 1 } }
  const noPath: StoredOligoTable = { name: 'web.csv', parse: { oligos, skipped: 0 } }

  it('a file entry is written WITHOUT its oligos: name, path and switch only', () => {
    const stored = forStorage(file)
    expect(stored.parse).toEqual({ oligos: [], skipped: 0 })
    expect(stored).toMatchObject({ name: 'oDC.xlsx', path: 'D:/oDC.xlsx', active: false })
  })

  it('a folder and a list without a path keep their parse (a scan takes seconds; in the web build the copy is all there is)', () => {
    expect(forStorage(folder).parse.oligos).toEqual(oligos)
    expect(forStorage(noPath).parse.oligos).toEqual(oligos)
  })

  it('what exists only at runtime is never stored', () => {
    expect('readError' in forStorage({ ...folder, readError: 'x' })).toBe(false)
    expect('readError' in forStorage({ ...file, readError: 'x' })).toBe(false)
  })

  it('save writes the stripped form; the stored JSON does not contain the oligos of a file list', () => {
    const data = stubStorage()
    saveStoredOligoTables([file, folder, noPath])
    const raw = data.get(KEY)!
    const back = JSON.parse(raw) as StoredOligoTable[]
    expect(back[0].parse.oligos).toEqual([])
    expect(back[1].parse.oligos).toEqual(oligos)
    expect(back[2].parse.oligos).toEqual(oligos)
    expect(raw.match(/oDC001/g)?.length).toBe(2) // the folder's and the pathless list's, not the file's
  })

  it('a store an older build wrote is read WITHOUT the copies of its file entries, and they are removed from storage once', () => {
    const data = stubStorage([{ ...file, parse: { oligos, skipped: 3 }, added: [{ name: 'oDC999', sequence: 'ACGTACGTACGTACGT' }] }, folder, noPath])
    const loaded = loadStoredOligoTables()
    expect(loaded[0].parse.oligos).toEqual([])
    expect('added' in loaded[0]).toBe(false)
    expect(loaded[0].path).toBe('D:/oDC.xlsx')
    expect(loaded[1].parse.oligos).toEqual(oligos)
    expect(loaded[2].parse.oligos).toEqual(oligos)
    const rewritten = JSON.parse(data.get(KEY)!) as StoredOligoTable[]
    expect(rewritten[0].parse.oligos).toEqual([])
    expect('added' in rewritten[0]).toBe(false)
  })

  it('a list without a path that is not served keeps its stored copy through a save (the only copy there is is not destroyed); the switch follows', () => {
    const data = stubStorage([forStorage(file), noPath])
    // what the desktop app holds at runtime for the pathless list: no oligos, the reason; the user then switched it off
    saveStoredOligoTables([forStorage(file), { name: 'web.csv', parse: { oligos: [], skipped: 0 }, readError: 'No file location is stored.', active: false }])
    const back = JSON.parse(data.get(KEY)!) as StoredOligoTable[]
    expect(back[1].parse.oligos).toEqual(oligos)
    expect(back[1].active).toBe(false)
    expect('readError' in back[1]).toBe(false)
  })

  it('a file list that is unreadable has no copy stored, only its source (the reason is for this session)', () => {
    const data = stubStorage()
    saveStoredOligoTables([{ ...file, parse: { oligos: [], skipped: 0 }, readError: 'The file is not at D:/oDC.xlsx.' }])
    const back = JSON.parse(data.get(KEY)!) as StoredOligoTable[]
    expect(back[0]).toMatchObject({ name: 'oDC.xlsx', path: 'D:/oDC.xlsx' })
    expect(back[0].parse.oligos).toEqual([])
    expect('readError' in back[0]).toBe(false)
  })

  it('a store without copies is not written again by a load', () => {
    const data = stubStorage([forStorage(file), folder])
    const before = data.get(KEY)
    let writes = 0
    const setItem = (localStorage as unknown as { setItem: (k: string, v: string) => void }).setItem
    ;(localStorage as unknown as { setItem: (k: string, v: string) => void }).setItem = (k, v) => {
      writes++
      setItem(k, v)
    }
    loadStoredOligoTables()
    expect(writes).toBe(0)
    expect(data.get(KEY)).toBe(before)
  })

  it('a list an older build made inside the app (no file, no file name) is removed from storage when the set is loaded; a file list without a path stays (review 20.11.2026)', () => {
    const appMade: StoredOligoTable = { name: 'Custom cloning oligos', parse: { oligos, skipped: 0 }, active: true }
    const data = stubStorage([forStorage(file), appMade, noPath])
    const loaded = loadStoredOligoTables()
    expect(loaded.map((t) => t.name)).toEqual(['oDC.xlsx', 'web.csv'])
    expect((JSON.parse(data.get(KEY)!) as StoredOligoTable[]).map((t) => t.name)).toEqual(['oDC.xlsx', 'web.csv'])
  })

  it('a store that is full gives a message, not an exception', () => {
    const warning = vi.fn()
    vi.stubGlobal('window', { toastr: { warning } })
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    })
    expect(() => saveStoredOligoTables([folder])).not.toThrow()
    expect(warning).toHaveBeenCalledWith('Oligo tables could not be stored (too large).', 'Not saved')
  })
})
