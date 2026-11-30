// A list the user keeps as a FILE is read from the file at every use, never answered from a copy (issue #196, 10.11.2026). The numbers in the first test are the reported ones: with the
// next free number of the real list at oDC330, the app offered oDC312, oDC313, oDC314 and oDC284 from a stored copy that had not seen oDC312 to oDC329 and had been parsed by the
// reader before 2.16.51 (it lost oDC284). Lists here are small .csv files; the real list is measured by dev/oligo-tables/oligo-list-from-file-gate.mjs.
import { beforeEach, describe, expect, it } from 'vitest'
import { NO_STORED_PATH, SLOW_READ_MS, contentKey, locatedPaths, explainReadError, forgetParsedLists, readFileEntry, readProblems, readSources, sameEntries, shareRead, sourcesKey, unreadSources, type SourceReader } from './oligoSources'
import type { StoredOligoTable } from './oligoTableStore'
import { nextNames, numberingOf } from '../tools/cloning/oligoNumbering'

const SEQ = (n: number) => 'GATTACA' + n.toString(4).padStart(10, '0').replace(/0/g, 'A').replace(/1/g, 'C').replace(/2/g, 'G').replace(/3/g, 'T')
const name = (n: number) => 'oDC' + String(n).padStart(3, '0')
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const csv = (numbers: number[]) => 'Oligo Name,Sequence\n' + numbers.map((n) => `${name(n)},${SEQ(n)}`).join('\n')
const oligosOf = (numbers: number[]) => numbers.map((n) => ({ name: name(n), sequence: SEQ(n) }))
const toBuffer = (text: string): ArrayBuffer => {
  const u = new TextEncoder().encode(text)
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer
}
/** A reader over an object of path -> text; an absent path fails the way the desktop app's file call does. The object may be changed between reads (the file is edited meanwhile). */
const readerOf =
  (files: Record<string, string>): SourceReader =>
  async (path) => {
    if (!(path in files)) throw new Error(`Error invoking remote method 'quickopen:readFile': Error: ENOENT: no such file or directory, stat '${path}'`)
    return { name: path.split('/').pop()!, bytes: toBuffer(files[path]) }
  }

const PATH = 'D:/lists/oDC_oligo_list.csv'
// the copy an older build had stored: the list as it stood days ago (oDC001 to oDC311), without oDC284 (the old reader lost it)
const staleCopy: StoredOligoTable = { name: 'oDC_oligo_list.csv', path: PATH, parse: { oligos: oligosOf(range(1, 311).filter((n) => n !== 284)), skipped: 0 } }

beforeEach(forgetParsedLists)

describe('issue #196: the numbers come from the file, not from a stored copy', () => {
  it('control: the stored copy alone gives the four names that were reported', () => {
    expect(nextNames(numberingOf(staleCopy.parse.oligos)!, 4)).toEqual(['oDC284', 'oDC312', 'oDC313', 'oDC314'])
  })

  it('the file, which now ends at oDC329, gives oDC330, whatever was stored', async () => {
    const [entry] = await readSources([staleCopy], readerOf({ [PATH]: csv(range(1, 329)) }))
    expect(entry.readError).toBeUndefined()
    expect(entry.parse.oligos).toEqual(oligosOf(range(1, 329)))
    expect(nextNames(numberingOf(entry.parse.oligos)!, 1)).toEqual(['oDC330'])
  })

  it('a list edited between two uses is read as it is each time', async () => {
    const files = { [PATH]: csv(range(1, 329)) }
    const read = readerOf(files)
    expect((await readFileEntry(staleCopy, read)).parse.oligos.length).toBe(329)
    files[PATH] = csv(range(1, 333)) // oDC330 to oDC333 written meanwhile
    const again = await readFileEntry(staleCopy, read)
    expect(again.parse.oligos.length).toBe(333)
    expect(nextNames(numberingOf(again.parse.oligos)!, 1)).toEqual(['oDC334'])
  })
})

describe('a file that cannot be read', () => {
  it('gives NO oligos and the reason, never the stored copy', async () => {
    const [entry] = await readSources([staleCopy], readerOf({}))
    expect(entry.parse.oligos).toEqual([])
    expect(entry.readError).toBe(`The file is not at ${PATH}.`)
    expect(entry.name).toBe(staleCopy.name)
    expect(entry.path).toBe(PATH)
  })

  it('does not keep what an earlier read of the SAME session found', async () => {
    const files: Record<string, string> = { [PATH]: csv(range(1, 20)) }
    const read = readerOf(files)
    expect((await readFileEntry(staleCopy, read)).parse.oligos.length).toBe(20)
    delete files[PATH] // the drive is gone
    const gone = await readFileEntry(staleCopy, read)
    expect(gone.parse.oligos).toEqual([])
    expect(gone.readError).toMatch(/not at/)
  })

  it('a table the reader cannot parse is a failure with its message, not a throw', async () => {
    const throwing: SourceReader = async () => {
      throw new Error('Invalid zip')
    }
    const entry = await readFileEntry(staleCopy, throwing)
    expect(entry.parse.oligos).toEqual([])
    expect(entry.readError).toBe('Invalid zip')
  })

  it('is said in words: not found, no permission, held by another program, anything else without the wrapper of the call', () => {
    expect(explainReadError('W:/a.xlsx', new Error("Error invoking remote method 'quickopen:readFile': Error: ENOENT: no such file or directory, stat 'W:/a.xlsx'"))).toBe('The file is not at W:/a.xlsx.')
    expect(explainReadError('W:/a.xlsx', new Error('EACCES: permission denied'))).toBe('No permission to read W:/a.xlsx.')
    expect(explainReadError('W:/a.xlsx', new Error('EBUSY: resource busy or locked'))).toBe('W:/a.xlsx is held by another program.')
    expect(explainReadError('W:/a.xlsx', new Error("Error invoking remote method 'quickopen:readFile': Error: something else"))).toBe('something else')
  })
})

describe('the parse is remembered only for the bytes it was made from', () => {
  const entry: StoredOligoTable = { name: 'l.csv', path: PATH, parse: { oligos: [], skipped: 0 } }

  it('the same bytes give the same parse (no second unzip on every focus), changed bytes a new one', async () => {
    const files: Record<string, string> = { [PATH]: csv(range(1, 5)) }
    const read = readerOf(files)
    const a = await readFileEntry(entry, read)
    const b = await readFileEntry(entry, read)
    expect(b.parse).toBe(a.parse)
    files[PATH] = csv(range(1, 6))
    const c = await readFileEntry(entry, read)
    expect(c.parse).not.toBe(a.parse)
    expect(c.parse.oligos.length).toBe(6)
    files[PATH] = csv(range(1, 5)) // back to the first bytes: parsed again, and equal
    const d = await readFileEntry(entry, read)
    expect(d.parse.oligos).toEqual(a.parse.oligos)
  })

  it('one changed base in a file of the same length is a change', async () => {
    const files: Record<string, string> = { [PATH]: csv(range(1, 5)) }
    const read = readerOf(files)
    const before = await readFileEntry(entry, read)
    files[PATH] = files[PATH].replace(SEQ(3), SEQ(3).replace('GATTACA', 'GATTACC'))
    expect(files[PATH].length).toBe(csv(range(1, 5)).length)
    const after = await readFileEntry(entry, read)
    expect(after.parse.oligos[2].sequence).toBe(SEQ(3).replace('GATTACA', 'GATTACC'))
    expect(before.parse.oligos[2].sequence).toBe(SEQ(3))
  })

  it('the key tells apart a different length, a different byte and the same bytes', () => {
    const a = toBuffer('Oligo Name,Sequence\noDC001,GATTACAAAAAAAAAAA')
    expect(contentKey(a)).toBe(contentKey(toBuffer('Oligo Name,Sequence\noDC001,GATTACAAAAAAAAAAA')))
    expect(contentKey(a)).not.toBe(contentKey(toBuffer('Oligo Name,Sequence\noDC001,GATTACAAAAAAAAAAC')))
    expect(contentKey(a)).not.toBe(contentKey(toBuffer('Oligo Name,Sequence\noDC001,GATTACAAAAAAAAAAAA')))
  })
})

describe('entries that are not files with a path', () => {
  const noPath: StoredOligoTable = { name: 'old.xlsx', parse: { oligos: oligosOf(range(1, 40)), skipped: 0 } }
  const folder: StoredOligoTable = { name: 'Lab oligos', parse: { oligos: oligosOf(range(1, 40)), skipped: 0 }, folder: { key: 'W:/oligos', tables: 3, skippedFiles: 0 } }

  it('in the desktop app a list without a stored path is not answered from its copy: no oligos, and what to do', async () => {
    const [entry] = await readSources([noPath], readerOf({}))
    expect(entry.parse.oligos).toEqual([])
    expect(entry.readError).toBe(NO_STORED_PATH)
  })

  it('in the web build, which cannot read files at all, the copy is all there is', async () => {
    const [entry] = await readSources([noPath], null)
    expect(entry).toBe(noPath)
  })

  it('a folder is returned as it is: its scan is the Rescan button, not a read at every use', async () => {
    const [entry] = await readSources([folder], readerOf({}))
    expect(entry).toBe(folder)
  })

  it('a file with a path in a build that cannot read files says so', async () => {
    const [entry] = await readSources([staleCopy], null)
    expect(entry.parse.oligos).toEqual([])
    expect(entry.readError).toMatch(/desktop app/)
  })
})

describe('unreadSources: what is shown before the files have been read', () => {
  const noPath: StoredOligoTable = { name: 'old.xlsx', parse: { oligos: oligosOf(range(1, 40)), skipped: 0 } }
  const folder: StoredOligoTable = { name: 'Lab oligos', parse: { oligos: oligosOf(range(1, 40)), skipped: 0 }, folder: { key: 'W:/oligos', tables: 3, skippedFiles: 0 } }
  const fileOnly: StoredOligoTable = { name: 'l.csv', path: PATH, parse: { oligos: [], skipped: 0 } }

  it('in the desktop app a list without a path shows no copy and says why; a file list and a folder are as stored', () => {
    const [a, b, c] = unreadSources([noPath, fileOnly, folder], readerOf({}))
    expect(a.parse.oligos).toEqual([])
    expect(a.readError).toBe(NO_STORED_PATH)
    expect(b).toBe(fileOnly)
    expect(c).toBe(folder)
  })

  it('in the web build everything is as stored', () => {
    expect(unreadSources([noPath, fileOnly, folder], null)).toEqual([noPath, fileOnly, folder])
  })
})

describe('readSources', () => {
  it('keeps the order and the switches of the set, reads each file for itself, and one failing file does not take the others', async () => {
    const a: StoredOligoTable = { name: 'a.csv', path: 'D:/a.csv', active: false, parse: { oligos: [], skipped: 0 } }
    const b: StoredOligoTable = { name: 'b.csv', path: 'D:/b.csv', parse: { oligos: [], skipped: 0 } }
    const c: StoredOligoTable = { name: 'c.csv', path: 'D:/c.csv', parse: { oligos: [], skipped: 0 } }
    const out = await readSources([a, b, c], readerOf({ 'D:/a.csv': csv([1, 2]), 'D:/c.csv': csv([3]) }))
    expect(out.map((t) => t.name)).toEqual(['a.csv', 'b.csv', 'c.csv'])
    expect(out.map((t) => t.parse.oligos.length)).toEqual([2, 0, 1])
    expect(out.map((t) => !!t.readError)).toEqual([false, true, false])
    expect(out[0].active).toBe(false)
  })
})

describe('sameEntries (a read that finds nothing new re-renders nothing)', () => {
  const a: StoredOligoTable = { name: 'a.csv', path: 'D:/a.csv', parse: { oligos: oligosOf([1, 2, 3]), skipped: 0 } }

  it('the same entries, or equal ones with parses of their own, are the same', () => {
    expect(sameEntries([a], [a])).toBe(true)
    expect(sameEntries([a], [{ ...a, parse: { oligos: oligosOf([1, 2, 3]), skipped: 0 } }])).toBe(true)
  })

  it('a different oligo, count, switch, path, error or folder is not', () => {
    expect(sameEntries([a], [{ ...a, parse: { oligos: oligosOf([1, 2, 4]), skipped: 0 } }])).toBe(false)
    expect(sameEntries([a], [{ ...a, parse: { oligos: oligosOf([1, 2]), skipped: 0 } }])).toBe(false)
    expect(sameEntries([a], [{ ...a, active: false }])).toBe(false)
    expect(sameEntries([a], [{ ...a, path: 'D:/b.csv' }])).toBe(false)
    expect(sameEntries([a], [{ ...a, readError: 'x' }])).toBe(false)
    expect(sameEntries([a], [{ ...a, folder: { key: 'k', tables: 1, skippedFiles: 0 } }])).toBe(false)
    expect(sameEntries([a], [a, a])).toBe(false)
  })
})

// issue #197 review (11.11.2026): reads were shared by "whatever is in flight". A read that started BEFORE a list was added resolves to the set without it; a window that had
// added the list and asked again while that read was still running was handed the older set.
describe('shareRead (concurrent readers share a read only when they read the same sources)', () => {
  const a: StoredOligoTable = { name: 'a.csv', path: 'D:/lists/a.csv', parse: { oligos: [], skipped: 0 } }
  const b: StoredOligoTable = { name: 'b.csv', path: 'D:/lists/b.csv', parse: { oligos: [], skipped: 0 } }
  const slow = (value: StoredOligoTable[]) => {
    let release!: () => void
    const promise = new Promise<StoredOligoTable[]>((res) => (release = () => res(value)))
    return { start: () => promise, release }
  }

  it('the same sources asked twice while the read runs: one read', async () => {
    const r = slow([a])
    let started = 0
    const first = shareRead(sourcesKey([a]), () => (started++, r.start()))
    const second = shareRead(sourcesKey([a]), () => (started++, r.start()))
    r.release()
    expect(await first).toEqual([a])
    expect(await second).toEqual([a])
    expect(started).toBe(1)
  })

  it('a list added while a read runs: the reader that asks afterwards gets a read WITH it, not the one in flight', async () => {
    const old = slow([a])
    const before = shareRead(sourcesKey([a]), old.start) // started before the add, still running
    const withB = slow([a, b])
    const after = shareRead(sourcesKey([a, b]), withB.start) // the window that added b asks again
    old.release()
    withB.release()
    expect((await after).map((t) => t.name)).toEqual(['a.csv', 'b.csv'])
    expect((await before).map((t) => t.name)).toEqual(['a.csv'])
  })

  it('a switch or a path is part of the key, the oligos are not', () => {
    expect(sourcesKey([a])).not.toBe(sourcesKey([{ ...a, active: false }]))
    expect(sourcesKey([a])).not.toBe(sourcesKey([{ ...a, path: 'E:/a.csv' }]))
    expect(sourcesKey([a])).toBe(sourcesKey([{ ...a, parse: { oligos: oligosOf([1]), skipped: 0 } }]))
  })
})

describe('readProblems (what a read of the lists leaves for the next report)', () => {
  const ok: StoredOligoTable = { name: 'a.csv', path: 'D:/lists/a.csv', parse: { oligos: oligosOf([1]), skipped: 0 } }
  it('nothing for a quick read of readable lists', () => {
    expect(readProblems([ok], 12)).toBe('')
  })
  it('names each list that could not be read with its reason, and a read that took long', () => {
    const gone: StoredOligoTable = { name: 'b.csv', path: 'W:/lists/b.csv', parse: { oligos: [], skipped: 0 }, readError: 'The file is not at W:/lists/b.csv.' }
    expect(readProblems([ok, gone], 12)).toBe('Oligo tables, not read: b.csv: The file is not at W:/lists/b.csv.')
    expect(readProblems([ok], SLOW_READ_MS + 800)).toBe(`Oligo tables, the read took ${SLOW_READ_MS + 800} ms`)
  })
})

// Review 20.11.2026: "oJF_oligo_list.xlsx" was stored without a path (picked before paths were kept) and lay in the same folder as the oDC list, while Rescan asked for it to be
// added again. Such a list is looked for under its own name in the folders the other lists come from.
describe('a file list stored without a path is looked for beside the other lists', () => {
  const withPath: StoredOligoTable = { name: 'oDC_oligo_list.csv', path: PATH, parse: { oligos: [], skipped: 0 } }
  const noPath: StoredOligoTable = { name: 'oJF_list.csv', active: false, parse: { oligos: oligosOf(range(1, 3)), skipped: 0 } }

  it('found in exactly one of those folders: read from there, and the path is reported so it can be stored', async () => {
    const stored = [withPath, noPath]
    const read = await readSources(stored, readerOf({ [PATH]: csv(range(1, 5)), 'D:/lists/oJF_list.csv': csv(range(7, 9)) }))
    expect(read[1].path).toBe('D:/lists/oJF_list.csv')
    expect(read[1].parse.oligos).toEqual(oligosOf(range(7, 9))) // the file, not the stored copy
    expect(read[1].active).toBe(false)
    expect(read[1].readError).toBeUndefined()
    expect([...locatedPaths(stored, read)]).toEqual([['oJF_list.csv', 'D:/lists/oJF_list.csv']])
  })

  it('found nowhere: no oligos, and the reason (the stored copy is not served)', async () => {
    const read = await readSources([withPath, noPath], readerOf({ [PATH]: csv(range(1, 5)) }))
    expect(read[1].readError).toBe(NO_STORED_PATH)
    expect(read[1].parse.oligos).toEqual([])
  })

  it('found in two folders: neither is guessed, both are named', async () => {
    const other: StoredOligoTable = { name: 'b.csv', path: 'E:/other/b.csv', parse: { oligos: [], skipped: 0 } }
    const read = await readSources([withPath, other, noPath], readerOf({ [PATH]: csv([1]), 'E:/other/b.csv': csv([2]), 'D:/lists/oJF_list.csv': csv([3]), 'E:/other/oJF_list.csv': csv([4]) }))
    expect(read[2].path).toBeUndefined()
    expect(read[2].parse.oligos).toEqual([])
    expect(read[2].readError).toMatch(/several folders \(D:\/lists\/oJF_list\.csv; E:\/other\/oJF_list\.csv\)/)
  })
})
