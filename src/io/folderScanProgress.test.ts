// UI prototype c (28.11.2026), a folder scan that showed nothing on screen read as a broken app.
// A folder walk reports how far it is (count so far + the files found since the last report), over IPC from the main process and through the
// renderer's multi-folder walk; the result of the walk is the same with or without a listener. The wording is one definition.
import { describe, it, expect, vi, afterEach } from 'vitest'
import fs, { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { listFolder } from '../../electron/quickOpenFs.cjs'
import { folderReadProgressText, folderScanDoneText, folderScanProgressText, listAllFolderFiles } from './quickOpen'
import { FolderScanStatus } from '../workspace/FolderBar'

afterEach(() => {
  vi.restoreAllMocks()
  delete (globalThis as Record<string, unknown>).window
})

// nested, so a slow listing is slow in sequence (sibling folders are read in parallel by the walk)
function tree(): string {
  const dir = mkdtempSync(join(tmpdir(), 'scanprog-'))
  let at = dir
  for (let d = 0; d < 6; d++) {
    at = join(at, `p${d}`)
    mkdirSync(at)
    for (let f = 0; f < 5; f++) writeFileSync(join(at, `pDC${d}${f}.gb`), 'x')
  }
  return dir
}

describe('the main-process walk reports its progress', () => {
  it('a slow listing (a share) emits progress whose batches add up to the result, and the result is unchanged', async () => {
    const dir = tree()
    const plain = await listFolder(dir)
    const real = fs.promises.readdir.bind(fs.promises)
    vi.spyOn(fs.promises, 'readdir').mockImplementation((async (...a: Parameters<typeof real>) => {
      await new Promise((r) => setTimeout(r, 120))
      return real(...a)
    }) as typeof fs.promises.readdir)
    const reports: { found: number; files: string[] }[] = []
    const slow = await listFolder(dir, undefined, (p: { found: number; files: string[] }) => reports.push(p))
    expect(slow.files).toEqual(plain.files)
    expect(reports.length).toBeGreaterThan(0)
    const seen = reports.flatMap((r) => r.files)
    for (const f of seen) expect(plain.files).toContain(f)
    for (let i = 1; i < reports.length; i++) expect(reports[i].found).toBeGreaterThanOrEqual(reports[i - 1].found)
  })
})

describe('the renderer walk forwards the progress of each folder', () => {
  it('tags the batches with their folder and counts over all folders', async () => {
    let listener: ((id: string, p: { found: number; dirs: number; files: string[] }) => void) | null = null
    ;(globalThis as Record<string, unknown>).window = {
      seqEditorNative: {
        onListProgress: (cb: typeof listener) => {
          listener = cb
          return () => (listener = null)
        },
        listFolder: async (dir: string, _exts: unknown, scanId?: string) => {
          if (scanId && listener) listener(scanId, { found: 2, dirs: 1, files: [`${dir}-a.gb`, `${dir}-b.gb`] })
          return { files: [`${dir}-a.gb`, `${dir}-b.gb`, `${dir}-c.gb`], truncated: false, reason: null }
        },
      },
    }
    const reports: { found: number; files: { folderIdx: number; rel: string }[] }[] = []
    const res = await listAllFolderFiles(
      [
        { kind: 'directory', name: 'A', __nativePath: 'A' },
        { kind: 'directory', name: 'B', __nativePath: 'B' },
      ] as never,
      (p) => reports.push(p),
    )
    expect(res.files).toHaveLength(6)
    expect(reports.map((r) => r.found)).toEqual([2, 5]) // B's two come after A's three
    expect(reports[1].files.map((f) => [f.folderIdx, f.rel])).toEqual([[1, 'B-a.gb'], [1, 'B-b.gb']])
    expect(listener).toBeNull() // unsubscribed after each walk
  })
})

describe('one wording, one component', () => {
  it('says what is read and how far, then the count', () => {
    expect(folderScanProgressText(340)).toBe('Indexing folder: 340 sequence files found')
    expect(folderScanProgressText(1)).toBe('Indexing folder: 1 sequence file found')
    expect(folderScanDoneText(1814)).toBe('1,814 sequence files')
    expect(folderReadProgressText(340, 1314)).toBe('Reading sequence files: 340 of 1,314')
    expect(renderToStaticMarkup(createElement(FolderScanStatus, { scanning: { found: 12 }, count: null }))).toContain('app-folder-scan__spinner')
    expect(renderToStaticMarkup(createElement(FolderScanStatus, { scanning: null, count: 7 }))).toContain('7 sequence files')
    expect(renderToStaticMarkup(createElement(FolderScanStatus, { scanning: null, count: null }))).toBe('')
  })
})
