// The library index follows the folder set: a folder removed during a scan, and a folder that cannot be read.
//
// Whole-app review 22.11.2026:
//   * search-reads-designer-23: removing a folder while it was being scanned did not stop the scan. It went on
//     publishing the removed folder's records ("No folder selected." above a list of hits), and where the set
//     that was left had a cached index, the stale records were shown over it.
//   * search-reads-designer-22 (and io-folders-quickopen-diagnostics-02): a folder that could not be read was
//     indexed as empty without a notice, and that index, lacking the folder's constructs, was stored over the
//     complete one and served in later sessions.
//
// The REAL useLibraryIndex and useFolderSet are mounted (react-dom on a container that does nothing), the real
// parseSequenceFile reads the files; the desktop app is stood in for by a native bridge over folders held in
// memory (with a gate that holds file reads, as a slow share does) and IndexedDB in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const disk = new Map<string, Record<string, string>>() // folder path -> file name -> text; a folder that is not here cannot be read
  // `native`: the app's own main-process file access (electron/quickOpenFs.cjs) over real folders, for the test of a folder that cannot be read
  const state = { hold: null as Promise<void> | null, native: null as null | { listFolder(dir: string, exts: unknown, opts: unknown): Promise<unknown>; readFileBytes(dir: string, name: string): Promise<unknown> } }
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: {
      pickFolder: async () => null,
      listFolder: async (dir: string, exts: unknown, opts: unknown) => (state.native ? state.native.listFolder(dir, exts, opts) : { files: Object.keys(disk.get(dir)!), truncated: false, reason: null }),
      readFile: async (dir: string, name: string) => {
        if (state.native) return state.native.readFileBytes(dir, name)
        if (state.hold) await state.hold
        const text = disk.get(dir)?.[name]
        if (text === undefined) throw new Error(`ENOENT: ${dir}/${name}`)
        return { name, data: new TextEncoder().encode(text).buffer, path: `${dir}/${name}` }
      },
    },
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, disk, state }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))
// openFile.ts pulls in the editor store; the index only uses its parser, which lives in parseSequenceFile.ts
vi.mock('../io/openFile', async () => ({ parseSequenceFile: (await import('../io/parseSequenceFile')).parseSequenceFile }))

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { listFolder, readFileBytes } from '../../electron/quickOpenFs.cjs'
import { FOLDERS_KEY } from '../io/quickOpen'
import { useLibraryIndex, type LibraryIndexApi } from './useLibraryIndex'
import { folderSetKey } from './searchIndexCache'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const genbank = (name: string) =>
  [`LOCUS       ${name.padEnd(16)}      20 bp    DNA     circular SYN 01-JAN-2026`, 'FEATURES             Location/Qualifiers', '     misc_feature    1..10', `                     /label="in ${name}"`, 'ORIGIN', '        1 acgtacgtac gtacgtacgt', '//', ''].join('\n')
const filesOf = (prefix: string, n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}.gb`, genbank(`${prefix}${i + 1}`)]))

function holdReads(): () => void {
  let release!: () => void
  env.state.hold = new Promise<void>((r) => (release = r))
  return () => {
    env.state.hold = null
    release()
  }
}

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

const mounted: Array<() => Promise<void>> = []
/** The Search library window's index: the latest result of the hook, and the record names of every index it showed. */
async function openSearchWindow(): Promise<{ readonly api: LibraryIndexApi; shown: string[] }> {
  const box = { api: null as LibraryIndexApi | null }
  const shown: string[] = []
  function Probe() {
    box.api = useLibraryIndex()
    const names = box.api.index ? box.api.index.records.map((r) => r.displayName).join(',') || '(no records)' : '(no index)'
    if (shown.at(-1) !== names) shown.push(names)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  mounted.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
    shown,
  }
}

beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
  env.state.hold = null
  env.disk.set('F:/plasmids/A', filesOf('pA', 6))
  env.disk.set('F:/plasmids/B', filesOf('pB', 2))
})
afterEach(async () => {
  env.state.hold = null
  env.state.native = null
  for (const unmount of mounted.splice(0)) await unmount()
})

describe('a folder removed while it is being scanned', () => {
  it('the only folder: the scan stops, and nothing of the folder is shown afterwards', async () => {
    env.idb.set(FOLDERS_KEY, [folder('A')])
    const release = holdReads()
    const w = await openSearchWindow()
    await settle()
    expect(w.api.scanning).toEqual({ done: 0, total: 6 })

    await act(async () => void (await w.api.folderSet.removeFolder(0)))
    const before = w.shown.length
    release()
    await settle(60)
    expect(w.api.folderSet.folders).toEqual([])
    expect(w.api.index).toBeNull()
    expect(w.api.scanning).toBeNull()
    expect(w.shown.slice(before)).toEqual([]) // no index was published after the removal
    expect(env.idb.has(folderSetKey([folder('A')]))).toBe(false)
  })

  it('one of two, with a stored index for the one that is left: that index stands', async () => {
    env.idb.set(FOLDERS_KEY, [folder('A'), folder('B')])
    env.idb.set(folderSetKey([folder('B')]), { records: [{ folderIdx: 0, folderName: 'B', rel: 'cached-of-B.gb', displayName: 'cached-of-B.gb', comments: [], circular: true, length: 4, sequence: 'acgt', features: [] }], failed: [], savedAt: 1 })
    const release = holdReads()
    const w = await openSearchWindow()
    await settle()
    expect(w.api.scanning?.total).toBe(8)

    await act(async () => void (await w.api.folderSet.removeFolder(0)))
    release()
    await settle(60)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['cached-of-B.gb'])
    expect(w.api.scanning).toBeNull()
    expect(w.shown.some((names) => names.includes('pA'))).toBe(false)
  })

  it('control: left alone, the scan indexes every file and stores the index', async () => {
    // folders of their own: the index cache keeps its last index in memory, across the tests of this file
    env.disk.set('F:/plasmids/C', filesOf('pC', 3))
    env.disk.set('F:/plasmids/D', filesOf('pD', 2))
    env.idb.set(FOLDERS_KEY, [folder('C'), folder('D')])
    const w = await openSearchWindow()
    await settle(80)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['pC1.gb', 'pC2.gb', 'pC3.gb', 'pD1.gb', 'pD2.gb'])
    expect(w.api.scan).toEqual({ truncated: false, reason: null, truncatedFolders: [], unreadableFolders: [] })
    expect(env.idb.has(folderSetKey([folder('C'), folder('D')]))).toBe(true)
  })
})

describe('a folder that cannot be read', () => {
  it('is named as incomplete, and the index without its constructs does not replace the stored one', async () => {
    // REAL folders, read through the app's own main-process file access: what that answers for a folder that is gone is the defect
    const root = mkdtempSync(join(tmpdir(), 'library-unreadable-'))
    const dirs = { Local: join(root, 'Local'), Share: join(root, 'Share') }
    for (const [name, dir] of Object.entries(dirs)) {
      mkdirSync(dir)
      for (const [file, text] of Object.entries(filesOf(name === 'Local' ? 'pL' : 'pS', name === 'Local' ? 6 : 2))) writeFileSync(join(dir, file), text)
    }
    env.state.native = { listFolder, readFileBytes }
    const folders = [
      { kind: 'directory' as const, name: 'Local', __nativePath: dirs.Local },
      { kind: 'directory' as const, name: 'Share', __nativePath: dirs.Share },
    ]
    env.idb.set(FOLDERS_KEY, folders)
    const w = await openSearchWindow()
    await settle(150)
    const key = folderSetKey(folders)
    expect((env.idb.get(key) as { records: unknown[] }).records).toHaveLength(8)

    rmSync(dirs.Share, { recursive: true }) // the share goes offline
    await act(async () => void (await w.api.rescan()))
    expect(w.api.index?.records).toHaveLength(6)
    expect(w.api.scan).toEqual({ truncated: true, reason: 'unreadable', truncatedFolders: ['Share'], unreadableFolders: ['Share'] })
    expect((env.idb.get(key) as { records: unknown[] }).records).toHaveLength(8)
  })
})
