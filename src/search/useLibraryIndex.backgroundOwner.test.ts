// The library index of the general folder set is read in the background from the start of the app, by one owner, and a window shows that owner's index
// (29.11.2026: the index was React state of the Search library window, so nothing was read until the window opened, and every window began from nothing).
//
// What is pinned here, each with the number of file reads as the witness that nothing is read twice:
//   * a window that opens WHILE the background reading runs shows its growing index and its progress, and starts no reading of its own;
//   * a window that opens AFTER it shows the whole index at once, never "Reading files", and reads nothing; closed and opened again, likewise;
//   * a folder removed elsewhere (Quick-open) while no window is open supersedes the reading under way: nothing of the removed folder is published after the change;
//   * Rescan in the window reads every file again;
//   * a stored index is shown without a read; a walk cut short is not stored, and a window that opens on it does not read again (Rescan does);
//   * a folder that needs the user's permission is not read at start and nobody is asked; the window asks when it shows the set, as before;
//   * a window that reads its files again on every showing (rescanStoredIndex, the Golden Gate window) still does so when the owner holds the index.
//
// The REAL owner, useLibraryIndex, followFolderSet and useFolderSet are mounted (react-dom on a container that does nothing, as in the other tests of the
// hook) over a native bridge with folders held in memory; the real parseSequenceFile reads the files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const disk = new Map<string, Record<string, string>>() // folder path -> file name -> text; a folder that is not here cannot be listed
  // `hold`: file reads wait for it (a slow share). `delayMs`: how long the read of a file takes. `reads`: every file read, as `dir/name`.
  const state = { hold: null as Promise<void> | null, delayMs: null as null | ((name: string) => number), reads: [] as string[] }
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: {
      pickFolder: async () => null,
      listFolder: async (dir: string) => {
        const files = disk.get(dir)
        if (!files) throw new Error(`ENOENT: ${dir}`)
        return { files: Object.keys(files), truncated: false, reason: null }
      },
      readFile: async (dir: string, name: string) => {
        state.reads.push(`${dir}/${name}`)
        if (state.hold) await state.hold
        if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs!(name)))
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
vi.mock('../util/idbStore', async () => {
  const { inMemoryIdbStore } = await import('../util/idbStoreInMemoryForTests')
  return { createIdbStore: () => inMemoryIdbStore(env.idb) }
})
// openFile.ts pulls in the editor store; the index only uses its parser, which lives in parseSequenceFile.ts
vi.mock('../io/openFile', async () => ({ parseSequenceFile: (await import('../io/parseSequenceFile')).parseSequenceFile }))

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY, type QuickOpenFolder } from '../io/quickOpen'
import { useFolderSet, type FolderSetApi } from '../io/useFolderSet'
import * as libraryIndex from './useLibraryIndex'
import type { LibraryIndexApi, LibraryIndexOptions, LibraryIndexOwner, LibraryIndexOwnerState } from './useLibraryIndex'
import { folderSetKey } from './searchIndexCache'
import { putStoredIndex } from './storedLibraryIndexForTests'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const genbank = (name: string) =>
  [`LOCUS       ${name.padEnd(16)}      20 bp    DNA     circular SYN 01-JAN-2026`, 'FEATURES             Location/Qualifiers', '     misc_feature    1..10', `                     /label="in ${name}"`, 'ORIGIN', '        1 acgtacgtac gtacgtacgt', '//', ''].join('\n')
const filesOf = (prefix: string, n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}.gb`, genbank(`${prefix}${i + 1}`)]))
const names = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}.gb`)

const { useLibraryIndex } = libraryIndex
// The owner and the start at app start were added on 29.11.2026. Reached by name, so that this file run against the code before (the project rules, the gate run
// against the old code) fails on what it checks rather than on an import: there, nothing starts, and the owner is one that never holds an index.
const NOTHING_HELD: LibraryIndexOwner = { getState: () => ({ key: '', index: null, completeIndex: null, scanning: null, walking: null, scan: null }), subscribe: () => () => undefined, show: async () => undefined, rescan: async () => null }
const since = libraryIndex as Partial<typeof libraryIndex>
const libraryIndexOwner = (storeKey?: string): LibraryIndexOwner => since.libraryIndexOwner?.(storeKey) ?? NOTHING_HELD
const startLibraryIndexInBackground = (): (() => void) => since.startLibraryIndexInBackground?.() ?? (() => undefined)

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
/** Let React flush every 20 ms until `done()` holds. */
async function until(done: () => boolean, limitMs = 4000) {
  const end = Date.now() + limitMs
  while (!done() && Date.now() < end) await wait(20)
  expect(done(), 'condition reached before the limit').toBe(true)
}
const cleanups: Array<() => void | Promise<void>> = []

interface Shown {
  index: string[] | null
  complete: string[] | null
  scanning: { done: number; total: number } | null
  folders: number
}
/** A window on the index: the latest result of the hook and every distinct state it rendered. */
async function openWindow(storeKey?: string, options?: LibraryIndexOptions): Promise<{ readonly api: LibraryIndexApi; renders: Shown[]; close: () => Promise<void> }> {
  const box = { api: null as LibraryIndexApi | null }
  const renders: Shown[] = []
  function Probe() {
    const api = (box.api = useLibraryIndex(storeKey, options))
    const now: Shown = {
      index: api.index ? api.index.records.map((r) => r.displayName) : null,
      complete: api.completeIndex ? api.completeIndex.records.map((r) => r.displayName) : null,
      scanning: api.scanning,
      folders: api.folderSet.folders.length,
    }
    if (JSON.stringify(renders.at(-1)) !== JSON.stringify(now)) renders.push(now)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  let open = true
  const close = async () => {
    if (open) await act(async () => root.unmount())
    open = false
  }
  cleanups.push(close)
  return {
    get api() {
      return box.api!
    },
    renders,
    close,
  }
}

/** A component that only shows the general folder set, as the Quick-open field does (it is mounted for the whole session). */
async function openFolderField(): Promise<{ readonly api: FolderSetApi }> {
  const box = { api: null as FolderSetApi | null }
  function Field() {
    box.api = useFolderSet(() => undefined)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Field)))
  cleanups.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
  }
}

/** Start the reading at app start; every state of the owner of the general set from here on is kept. */
function startApp(): LibraryIndexOwnerState[] {
  const owner = libraryIndexOwner()
  const states: LibraryIndexOwnerState[] = []
  cleanups.push(owner.subscribe(() => states.push(owner.getState())))
  cleanups.push(startLibraryIndexInBackground())
  return states
}
const completeOf = (folders: QuickOpenFolder[]) => {
  const s = libraryIndexOwner().getState()
  return s.key === folderSetKey(folders) && !s.scanning && s.completeIndex ? s.completeIndex.records.map((r) => r.displayName) : null
}

beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
  env.state.hold = null
  env.state.delayMs = null
  env.state.reads = []
})
afterEach(async () => {
  env.state.hold = null
  env.state.delayMs = null
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

// Each test has folders of its own: the owner of the general set and the memory tier of the index cache live for the whole file, as they do for a session.
describe('the general folder set is read when the app starts', () => {
  it('with no window open, every file once, and the index is stored', async () => {
    env.disk.set('F:/plasmids/S1', filesOf('pS1x', 5))
    const set = [folder('S1')]
    env.idb.set(FOLDERS_KEY, set)
    startApp()
    await until(() => completeOf(set) !== null)
    expect(completeOf(set)).toEqual(names(5, 'pS1x'))
    expect(env.state.reads).toHaveLength(5)
    expect(env.idb.has(folderSetKey(set))).toBe(true)
  })

  it('a window opened while it runs shows the growing index and its progress, and reads nothing itself', async () => {
    env.disk.set('F:/plasmids/S2', filesOf('pS2x', 8))
    const set = [folder('S2')]
    env.idb.set(FOLDERS_KEY, set)
    // file n is there n x 100 ms after the reading began: the reading passes the 300-ms publish clock with files still to go
    env.state.delayMs = (name) => Number(name.match(/(\d+)\.gb$/)![1]) * 100
    startApp()
    await until(() => (libraryIndexOwner().getState().index?.records.length ?? 0) > 0 && !!libraryIndexOwner().getState().scanning)
    const w = await openWindow()
    await until(() => w.api.scanning === null && (w.api.index?.records.length ?? 0) === 8)
    const withFolders = w.renders.filter((r) => r.folders > 0)
    expect(withFolders[0].scanning).not.toBeNull() // the window came in on the reading under way
    expect(withFolders[0].scanning!.done).toBeLessThan(8)
    expect(withFolders[0].index?.length ?? 0).toBeGreaterThan(0) // with what was read so far
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(names(8, 'pS2x'))
    expect(env.state.reads).toHaveLength(8) // each file once: the window started no reading of its own
  })

  it('a window opened after it shows the whole index at once and reads nothing; closed and opened again, likewise', async () => {
    env.disk.set('F:/plasmids/S3', filesOf('pS3x', 4))
    const set = [folder('S3')]
    env.idb.set(FOLDERS_KEY, set)
    startApp()
    await until(() => completeOf(set) !== null)
    for (let opening = 0; opening < 2; opening++) {
      const w = await openWindow()
      await until(() => w.api.folderSet.folders.length === 1)
      await wait(40)
      const withFolders = w.renders.filter((r) => r.folders > 0)
      expect(withFolders.map((r) => r.index)).toEqual([names(4, 'pS3x')]) // one state from the first render on: the whole index
      expect(withFolders.every((r) => r.scanning === null)).toBe(true)
      expect(w.api.completeIndex).toBe(w.api.index)
      await w.close()
    }
    expect(env.state.reads).toHaveLength(4)
  })

  it('a stored index is shown without reading a file', async () => {
    env.disk.set('F:/plasmids/S4', filesOf('pS4x', 3))
    const set = [folder('S4')]
    env.idb.set(FOLDERS_KEY, set)
    putStoredIndex(env.idb, folderSetKey(set), { records: [{ folderIdx: 0, folderName: 'S4', rel: 'stored.gb', displayName: 'stored.gb', comments: [], circular: true, length: 4, sequence: 'acgt', features: [] }], failed: [], savedAt: 1 })
    startApp()
    await until(() => completeOf(set) !== null)
    const w = await openWindow()
    await until(() => w.api.index !== null)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['stored.gb'])
    expect(env.state.reads).toEqual([])
  })
})

describe('the set changes while it is read', () => {
  it('a folder removed in Quick-open with no window open: the reading of the old set publishes nothing afterwards, and the new set is read', async () => {
    env.disk.set('F:/plasmids/C1', filesOf('pC1x', 3))
    env.disk.set('F:/plasmids/C2', filesOf('pC2x', 3))
    const set = [folder('C1'), folder('C2')]
    env.idb.set(FOLDERS_KEY, set)
    const field = await openFolderField()
    let release!: () => void
    env.state.hold = new Promise<void>((r) => (release = r))
    const states = startApp()
    await until(() => libraryIndexOwner().getState().scanning?.total === 6)

    await act(async () => void (await field.api.removeFolder(1)))
    const before = states.length
    env.state.hold = null
    release()
    await until(() => completeOf([folder('C1')]) !== null)
    expect(completeOf([folder('C1')])).toEqual(names(3, 'pC1x'))
    const after = states.slice(before)
    expect(after.some((s) => s.key === folderSetKey(set))).toBe(false)
    expect(after.some((s) => s.index?.records.some((r) => r.displayName.startsWith('pC2x')))).toBe(false)
    expect(env.idb.has(folderSetKey(set))).toBe(false) // the reading that was overtaken stored nothing either
  })

  it('a folder added in Quick-open with no window open is read in the background', async () => {
    env.disk.set('F:/plasmids/C3', filesOf('pC3x', 2))
    env.disk.set('F:/plasmids/C4', filesOf('pC4x', 2))
    env.idb.set(FOLDERS_KEY, [folder('C3')])
    // the folder picker answers with C4 (the native picker of the desktop app)
    ;(window as unknown as { seqEditorNative: { pickFolder: () => Promise<string | null> } }).seqEditorNative.pickFolder = async () => 'F:/plasmids/C4'
    const field = await openFolderField()
    startApp()
    await until(() => completeOf([folder('C3')]) !== null)
    await act(async () => void (await field.api.addFolder()))
    await until(() => completeOf([folder('C3'), folder('C4')]) !== null)
    expect(completeOf([folder('C3'), folder('C4')])).toEqual([...names(2, 'pC3x'), ...names(2, 'pC4x')])
    ;(window as unknown as { seqEditorNative: { pickFolder: () => Promise<string | null> } }).seqEditorNative.pickFolder = async () => null
  })
})

describe('reading again', () => {
  it('Rescan in the window reads every file again', async () => {
    env.disk.set('F:/plasmids/R1', filesOf('pR1x', 3))
    const set = [folder('R1')]
    env.idb.set(FOLDERS_KEY, set)
    startApp()
    await until(() => completeOf(set) !== null)
    const w = await openWindow()
    await until(() => w.api.index !== null)
    env.disk.set('F:/plasmids/R1', filesOf('pR1x', 4)) // a construct was added to the folder since
    await act(async () => void (await w.api.rescan()))
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(names(4, 'pR1x'))
    expect(env.state.reads).toHaveLength(3 + 4)
  })

  it('a walk cut short is not stored; a window that opens on it shows it with its notice and does not read again, Rescan does', async () => {
    env.disk.set('F:/plasmids/T1', filesOf('pT1x', 3)) // T2 cannot be listed: a share that is offline
    const set = [folder('T1'), folder('T2')]
    env.idb.set(FOLDERS_KEY, set)
    startApp()
    await until(() => completeOf(set) !== null)
    expect(env.idb.has(folderSetKey(set))).toBe(false)
    const w = await openWindow()
    await until(() => w.api.index !== null)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(names(3, 'pT1x'))
    expect(w.api.scan).toEqual({ truncated: true, reason: 'unreadable', truncatedFolders: ['T2'], unreadableFolders: ['T2'] })
    expect(env.state.reads).toHaveLength(3)
    await act(async () => void (await w.api.rescan()))
    expect(env.state.reads).toHaveLength(6)
  })

  it('a window that reads its files on every showing still does so when the owner holds the index (the Golden Gate window)', async () => {
    const OWN = 'aSetOfItsOwn'
    env.disk.set('F:/plasmids/G1', filesOf('pG1x', 3))
    env.idb.set(OWN, [folder('G1')])
    const first = await openWindow(OWN, { rescanStoredIndex: true })
    await until(() => first.api.completeIndex !== null && first.api.scanning === null)
    await first.close()
    expect(env.state.reads).toHaveLength(3)

    let release!: () => void
    env.state.hold = new Promise<void>((r) => (release = r))
    const again = await openWindow(OWN, { rescanStoredIndex: true })
    await until(() => again.api.scanning !== null)
    // the index there is stays on show and is the complete one while the files are read again behind it
    expect(again.api.index?.records.map((r) => r.displayName)).toEqual(names(3, 'pG1x'))
    expect(again.api.completeIndex?.records.map((r) => r.displayName)).toEqual(names(3, 'pG1x'))
    expect(again.renders.filter((r) => r.folders > 0).every((r) => r.complete?.length === 3)).toBe(true)
    env.state.hold = null
    release()
    await until(() => again.api.scanning === null)
    expect(env.state.reads).toHaveLength(6)
  })
})

describe('a folder that needs the user permission', () => {
  it('is not read at start and nobody is asked; the window asks when it shows the set, as before', async () => {
    env.disk.set('F:/plasmids/P1', filesOf('pP1x', 2))
    const asked: string[] = []
    // a folder of the browser build: a handle whose read permission must be asked for again after a restart
    const handle = { kind: 'directory' as const, name: 'Web folder', queryPermission: async () => 'prompt', requestPermission: async () => (asked.push('Web folder'), 'denied') }
    env.idb.set(FOLDERS_KEY, [folder('P1'), handle])
    const states = startApp()
    await wait(150)
    expect(asked).toEqual([])
    expect(env.state.reads).toEqual([])
    expect(states.some((s) => s.scanning || s.index)).toBe(false)

    const w = await openWindow()
    await until(() => w.api.completeIndex !== null)
    expect(asked).toEqual(['Web folder'])
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(names(2, 'pP1x'))
  })
})
