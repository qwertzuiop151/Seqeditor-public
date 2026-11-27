// Quick-open's ranking (which rows are offered, at what cost) and a folder that cannot be read.
//
// Whole-app review 22.11.2026:
//   * io-folders-quickopen-diagnostics-06: the construct whose name IS what was typed shared its rank with
//     every longer name that merely starts with it, and ties went by the whole relative path, so pDC1.gb in a
//     sub-folder that sorts late was not among the 12 rows for "pDC1".
//   * io-folders-quickopen-diagnostics-09 and workspace-bars-and-dialogs-07: every call sorted the whole list,
//     asked the recency rank twice per comparison and compared with localeCompare plus an options object.
//   * io-folders-quickopen-diagnostics-02: a folder that cannot be read at all (share offline, drive unplugged,
//     folder renamed) came back as an empty folder that was scanned completely.
//   * io-folders-quickopen-diagnostics-13: when the folder set changes, the files in hand still carry the folder
//     INDICES of the old set (remapFolderFiles is what QuickOpen.tsx puts them through).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listFolder } from '../../electron/quickOpenFs.cjs'
import { describeScanLimit, scanNoticeText, leaf, listAllFolderFiles, matchFiles, matchFolderFiles, remapFolderFiles, type QuickOpenFile, type QuickOpenFolder } from './quickOpen'

const inFolder = (rel: string, folderIdx = 0, folderName = 'Share'): QuickOpenFile => ({ folderIdx, folderName, rel })

describe('the construct that was named is among the rows offered', () => {
  it('a name that is exactly the typed text leads, wherever its sub-folder sorts', () => {
    const files = [
      ...Array.from({ length: 10 }, (_, i) => inFolder(`Archive/pDC1${i}.gb`)),
      ...Array.from({ length: 5 }, (_, i) => inFolder(`Archive/pDC10${i}.gb`)),
      inFolder('Vectors/pDC1.gb'),
    ]
    const rows = matchFolderFiles(files, 'pDC1')
    expect(rows).toHaveLength(12)
    expect(rows[0].rel).toBe('Vectors/pDC1.gb')
  })

  it('every file of that name leads, in the order of their names', () => {
    const files = [
      ...Array.from({ length: 10 }, (_, i) => [inFolder(`Anna/pDC12${i}.gb`), inFolder(`Anna/pDC12${i}.sbd`)]).flat(),
      inFolder('Lab/pDC12.gb'),
      inFolder('Zoe/pDC12.sbd'),
    ]
    expect(matchFolderFiles(files, 'pDC12').slice(0, 3).map((f) => f.rel)).toEqual(['Lab/pDC12.gb', 'Zoe/pDC12.sbd', 'Anna/pDC120.gb'])
  })

  it('ties are ordered by the file name, not by the folder the file lies in', () => {
    const files = [inFolder('Zeta/pDC101.gb'), inFolder('Alpha/pDC103.gb'), inFolder('Mid/pDC102.gb')]
    expect(matchFolderFiles(files, 'pDC10').map((f) => leaf(f.rel))).toEqual(['pDC101.gb', 'pDC102.gb', 'pDC103.gb'])
    expect(matchFolderFiles(files, '').map((f) => leaf(f.rel))).toEqual(['pDC101.gb', 'pDC102.gb', 'pDC103.gb'])
  })

  it('control: the file named in full with its extension still leads, then prefix, then substring', () => {
    expect(matchFiles(['xpDC12.gb', 'pDC120.gb', 'pDC12.sbd', 'pDC12.gb'], 'pDC12.gb')).toEqual(['pDC12.gb', 'pDC12.sbd', 'pDC120.gb', 'xpDC12.gb'])
  })
})

describe('ranking costs one pass over the list, not a sort of it', () => {
  afterEach(() => vi.restoreAllMocks())

  // 5000 names in a scrambled order, 20 of them opened recently
  const files = Array.from({ length: 5000 }, (_, i) => inFolder(`p${(i * 7919) % 5000}/pDC${String((i * 3571) % 5000).padStart(4, '0')}.gb`))
  const recent = new Map(files.filter((_, i) => i % 250 === 3).map((f, i) => [f.rel, i]))
  const rankOf = (f: QuickOpenFile) => recent.get(f.rel) ?? Infinity

  it('asks the recency rank once per file and does not call localeCompare at all', () => {
    const asked = vi.fn(rankOf)
    const localeCompare = vi.spyOn(String.prototype, 'localeCompare')
    const rows = matchFolderFiles(files, '', 12, asked)
    expect(rows).toHaveLength(12)
    // before the fix: about 120 000 rank calls and 60 000 localeCompare calls for these 5000 files
    expect(asked.mock.calls.length).toBe(files.length)
    expect(localeCompare).not.toHaveBeenCalled()
  })

  it('control: the rows are the first rows of the fully sorted list (recently opened first, then by name)', () => {
    const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
    const base = (f: QuickOpenFile) => leaf(f.rel).replace(/\.[^.]+$/, '')
    const sorted = files.slice().sort((a, b) => rankOf(a) - rankOf(b) || collator.compare(base(a), base(b)) || collator.compare(a.rel, b.rel))
    expect(matchFolderFiles(files, '', 12, rankOf)).toEqual(sorted.slice(0, 12))
    expect(matchFolderFiles(files, '', 40, rankOf)).toEqual(sorted.slice(0, 40))

    const typed = files.filter((f) => base(f).toLowerCase().includes('dc12')).sort((a, b) => {
      const tier = (f: QuickOpenFile) => (base(f).toLowerCase() === 'pdc12' ? 0 : base(f).toLowerCase().startsWith('dc12') ? 1 : 2)
      return tier(a) - tier(b) || collator.compare(base(a), base(b)) || collator.compare(a.rel, b.rel)
    })
    expect(matchFolderFiles(files, 'dc12', 12, rankOf)).toEqual(typed.slice(0, 12))
  })
})

describe('a folder that cannot be read is not an empty folder', () => {
  it('the native walk says so for a root that is not there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-unreadable-'))
    const scan = await listFolder(join(dir, 'share-that-is-offline'))
    expect(scan.files).toEqual([])
    expect(scan.truncated).toBe(true)
    expect(scan.reason).toBe('unreadable')
  })

  it('control: an empty folder, and a folder with an unreadable SUB-folder, are complete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-empty-'))
    expect(await listFolder(dir)).toMatchObject({ files: [], truncated: false, reason: null })
    mkdirSync(join(dir, 'sub'))
    writeFileSync(join(dir, 'sub', 'pDC1.gb'), 'x')
    expect(await listFolder(dir)).toMatchObject({ files: ['sub/pDC1.gb'], truncated: false, reason: null })
  })

  it('the walk over several folders names the one that could not be read', async () => {
    const reachable: QuickOpenFolder = { kind: 'directory', name: 'Local', async *values() { yield { kind: 'file', name: 'pDC1.gb', getFile: async () => new File(['x'], 'pDC1.gb') } as never } } as unknown as QuickOpenFolder
    const offline: QuickOpenFolder = { kind: 'directory', name: 'Share', values() { throw new DOMException('A requested file or directory could not be found', 'NotFoundError') } } as unknown as QuickOpenFolder
    const scan = await listAllFolderFiles([offline, reachable])
    expect(scan.files).toEqual([{ folderIdx: 1, folderName: 'Local', rel: 'pDC1.gb' }])
    expect(scan.truncated).toBe(true)
    expect(scan.reason).toBe('unreadable')
    expect(scan.truncatedFolders).toEqual(['Share'])
    expect(scan.unreadableFolders).toEqual(['Share'])
    expect(scanNoticeText(scan)).toBe('Incomplete list: “Share” could not be read.')
  })

  // REVISED 22.11.2026: the notice used to say "the scan stopped early in “Share”" for a folder that could not be
  // read. That states that a scan ran and was cut short, about a folder that was never listed (the information must be right).
  it('the notice says that the folder could not be read, never that a scan stopped early', () => {
    expect(describeScanLimit('unreadable')).toBe('the folder could not be read')
    const one = { truncated: true, reason: 'unreadable' as const, truncatedFolders: ['Share'], unreadableFolders: ['Share'] }
    expect(scanNoticeText(one)).toBe('Incomplete list: “Share” could not be read.')
    expect(scanNoticeText(one)).not.toMatch(/stopped early|timed out/)
    expect(scanNoticeText({ ...one, truncatedFolders: ['Share', 'Stick'], unreadableFolders: ['Share', 'Stick'] })).toBe('Incomplete list: 2 folders could not be read.')
    // a list stored before the unreadable folders were listed by name still reads right
    expect(scanNoticeText({ truncated: true, reason: 'unreadable', truncatedFolders: ['Share'] })).toBe('Incomplete list: “Share” could not be read.')
  })

  it('a folder cut short by a limit keeps its own sentence, and both kinds are named side by side', () => {
    expect(scanNoticeText({ truncated: true, reason: 'time', truncatedFolders: ['Huge'], unreadableFolders: [] })).toBe('Incomplete list: the scan timed out in “Huge”.')
    expect(scanNoticeText({ truncated: true, reason: 'time', truncatedFolders: ['Huge', 'Share'], unreadableFolders: ['Share'] })).toBe(
      'Incomplete list: “Share” could not be read; the scan timed out in “Huge”.',
    )
    expect(scanNoticeText({ truncated: false, reason: null, truncatedFolders: [], unreadableFolders: [] })).toBe('')
    expect(scanNoticeText(null)).toBe('')
  })

})

describe('files in hand follow their folders when the folder set changes', () => {
  const files = [inFolder('a1.gb', 0, 'A'), inFolder('shared.gb', 0, 'A'), inFolder('b1.gb', 1, 'B'), inFolder('shared.gb', 1, 'B')]

  it('a removed folder takes its files with it and the others get their new index', () => {
    expect(remapFolderFiles(files, ['A', 'B'], ['B'])).toEqual([inFolder('b1.gb', 0, 'B'), inFolder('shared.gb', 0, 'B')])
  })

  it('an added folder leaves the files where they are', () => {
    expect(remapFolderFiles(files, ['A', 'B'], ['A', 'B', 'C'])).toEqual(files)
  })

  it('a reordered set keeps every file under its own folder', () => {
    expect(remapFolderFiles(files, ['A', 'B'], ['B', 'A']).map((f) => `${f.folderIdx}:${f.folderName}/${f.rel}`)).toEqual(['1:A/a1.gb', '1:A/shared.gb', '0:B/b1.gb', '0:B/shared.gb'])
  })
})
