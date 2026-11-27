// Quick-open's file list: overlapping folder walks, one kind of walk (no quick scan, no "Scan fully"), and what a render costs.
//
// Whole-app review 22.11.2026:
//   * io-folders-quickopen-diagnostics-13 and workspace-bars-and-dialogs-05: a walk that was started before a folder
//     was removed and landed after the walk of the new set put its list back. The removed folder's constructs were
//     offered again, the others carried the folder index of a set that no longer existed and opened from the wrong
//     folder, or not at all and without a word.
//   * io-folders-quickopen-diagnostics-14: the complete list of "Scan fully" was replaced, 30 s later, by the quiet
//     refresh, which walked with the 8 s limit again; the walk at the next start did the same.
//   * workspace-bars-and-dialogs-07 (and io-folders-quickopen-diagnostics-09): both fields ranked the whole folder
//     list on every render.
//
// The REAL QuickOpenProvider is mounted (react-dom on a container that does nothing: a probe reads the provider's
// state and renders nothing), with the real useFolderSet, quickOpen.ts and file cache. The desktop app is stood in
// for by a native bridge over folders held in memory (a walk can be held, as a slow share holds it) and IndexedDB
// in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  /** per folder path: what a quick and a full walk answer, and a gate that holds the answer */
  const disk = new Map<string, { quick: { files: string[]; truncated: boolean; reason: string | null }; full?: { files: string[]; truncated: boolean; reason: string | null }; hold?: Promise<void> }>()
  const walks: string[] = []
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  g.window = {
    seqEditorNative: {
      pickFolder: async () => null,
      listFolder: async (dir: string, _exts: unknown, opts?: { full?: boolean }) => {
        const folder = disk.get(dir)!
        walks.push(`${dir.split('/').pop()}:${opts?.full ? 'full' : 'quick'}`)
        if (folder.hold) await folder.hold
        return (opts?.full && folder.full) || folder.quick
      },
      readFile: async (dir: string, name: string) => {
        if (!disk.get(dir)?.quick.files.includes(name) && !disk.get(dir)?.full?.files.includes(name)) throw new Error(`ENOENT: ${dir}/${name}`)
        return { name, data: new TextEncoder().encode(`${dir}/${name}`).buffer, path: `${dir}/${name}` }
      },
    },
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, disk, walks }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))
// the real ranker, counted
vi.mock('../io/quickOpen', async (original) => {
  const actual = await original<typeof import('../io/quickOpen')>()
  return { ...actual, matchFolderFiles: vi.fn(actual.matchFolderFiles) }
})

import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY, matchFolderFiles } from '../io/quickOpen'
import { QuickOpenProvider, useQuickOpenApi } from './QuickOpen'

type Api = NonNullable<ReturnType<typeof useQuickOpenApi>>
const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const complete = (files: string[]) => ({ files, truncated: false, reason: null })
const offered = (api: Api) => api.files.map((f) => `${f.folderIdx}:${f.folderName}/${f.rel}`)

/** The walk of this folder waits until the returned function is called. */
function hold(name: string): () => void {
  let release!: () => void
  const entry = env.disk.get(`F:/plasmids/${name}`)!
  entry.hold = new Promise<void>((r) => (release = r))
  return () => {
    entry.hold = undefined
    release()
  }
}

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

const mounted: Array<() => Promise<void>> = []
const opened: string[] = []
/** The app with its Quick-open provider. `asked` is the typed text the probe asks rows for on EVERY render, as an open field does. */
async function startApp(asked?: string): Promise<{ readonly api: Api; rerender: () => Promise<void>; close: () => Promise<void> }> {
  const box = { api: null as Api | null, rerender: () => {} }
  function Probe() {
    box.api = useQuickOpenApi()
    if (asked !== undefined) box.api!.matchesFor(asked)
    return null
  }
  function App() {
    const [, setTick] = useState(0)
    box.rerender = () => setTick((n) => n + 1)
    return createElement(QuickOpenProvider, { onOpen: (file: File) => void file.text().then((t) => opened.push(t)), children: createElement(Probe) })
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(App)))
  await settle()
  const close = () => act(async () => root.unmount())
  mounted.push(close)
  return {
    get api() {
      return box.api!
    },
    rerender: () => act(async () => box.rerender()),
    close: async () => {
      mounted.splice(mounted.indexOf(close), 1)
      await close()
    },
  }
}

let clock = 1_000_000
beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
  env.walks.length = 0
  opened.length = 0
  vi.mocked(matchFolderFiles).mockClear()
  clock += 10_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
})
afterEach(async () => {
  for (const [, f] of env.disk) f.hold = undefined
  for (const unmount of mounted.splice(0)) await unmount()
  vi.restoreAllMocks()
})

describe('only the walk of the folder set as it is publishes its list', () => {
  beforeEach(() => {
    env.disk.set('F:/plasmids/Share', { quick: complete(['s1.gb', 'shared-name.gb']) })
    env.disk.set('F:/plasmids/Local', { quick: complete(['l1.gb', 'shared-name.gb']) })
    env.idb.set(FOLDERS_KEY, [folder('Share'), folder('Local')])
  })

  it('a folder removed while the walk of the old set runs: its files are gone at once and do not come back', async () => {
    const app = await startApp()
    expect(offered(app.api)).toEqual(['0:Share/s1.gb', '0:Share/shared-name.gb', '1:Local/l1.gb', '1:Local/shared-name.gb'])

    const release = hold('Share')
    let rescan!: Promise<void>
    await act(async () => void (rescan = app.api.rescan())) // the walk of [Share, Local] is under way
    await act(async () => void (await app.api.removeFolder(0)))
    // at once, before any walk has landed: the files follow their folders
    expect(app.api.folders.map((f) => f.name)).toEqual(['Local'])
    expect(offered(app.api)).toEqual(['0:Local/l1.gb', '0:Local/shared-name.gb'])

    release()
    await act(async () => rescan)
    await settle()
    expect(offered(app.api)).toEqual(['0:Local/l1.gb', '0:Local/shared-name.gb'])
    expect(app.api.rescanning).toBe(false)

    // and what is offered opens from the folder it lies in
    let ok = false
    await act(async () => void (ok = await app.api.openMatch(app.api.files[1])))
    await settle()
    expect(ok).toBe(true)
    expect(opened).toEqual(['F:/plasmids/Local/shared-name.gb'])
  })

  it('the only folder removed while it is walked: the list stays empty', async () => {
    env.idb.set(FOLDERS_KEY, [folder('Share')])
    const app = await startApp()
    const release = hold('Share')
    let rescan!: Promise<void>
    await act(async () => void (rescan = app.api.rescan()))
    await act(async () => void (await app.api.removeFolder(0)))
    release()
    await act(async () => rescan)
    await settle()
    expect(app.api.folders).toEqual([])
    expect(app.api.files).toEqual([])
    expect(app.api.ready).toBe(false)
  })

  it('control: a rescan that is left alone lists both folders', async () => {
    const app = await startApp()
    await act(async () => void (await app.api.rescan()))
    expect(offered(app.api)).toEqual(['0:Share/s1.gb', '0:Share/shared-name.gb', '1:Local/l1.gb', '1:Local/shared-name.gb'])
  })
})

// REVISED 22.11.2026. This block used to require that the complete list of "Scan fully" is not replaced by a quick walk
// (io-folders-quickopen-diagnostics-14). The distinction is gone (a folder that was added is meant to be scanned whole): there is
// ONE walk, it never asks the bridge for a "full" scan, and the field has no scanFully. `quick` in the stand-in below is simply what the
// one walk returns.
describe('there is one kind of walk: the first walk, the quiet refresh and the walk at the next start are the same', () => {
  const all = Array.from({ length: 100 }, (_, i) => `pDC${i}.gb`)
  beforeEach(() => {
    env.disk.set('F:/plasmids/Share', { quick: complete(all) })
    env.idb.set(FOLDERS_KEY, [folder('Share')])
  })

  it('every walk asks for the same scan, and the whole list is there after the first one', async () => {
    const app = await startApp()
    expect([app.api.files.length, app.api.scan?.truncated]).toEqual([100, false])
    expect('scanFully' in app.api).toBe(false)

    clock += 31_000 // the list is stale now
    await act(async () => app.api.refreshIfStale())
    await settle()
    expect([app.api.files.length, app.api.scan?.truncated]).toEqual([100, false])

    await app.close()
    const next = await startApp()
    await settle()
    expect([next.api.files.length, next.api.scan?.truncated]).toEqual([100, false])
    // never the old second argument: the walks are told apart by nothing
    expect(new Set(env.walks)).toEqual(new Set(['Share:quick']))
  })
})

describe('the rows of a field are ranked once, not on every render', () => {
  beforeEach(() => {
    env.disk.set('F:/plasmids/Big', { quick: complete(Array.from({ length: 1500 }, (_, i) => `pDC${i}.gb`)) })
    env.idb.set(FOLDERS_KEY, [folder('Big')])
  })

  it('renders of the app with nothing changed do not rank again', async () => {
    const app = await startApp('')
    expect(app.api.matchesFor('')).toHaveLength(12)
    const before = vi.mocked(matchFolderFiles).mock.calls.length
    for (let i = 0; i < 5; i++) await app.rerender()
    expect(vi.mocked(matchFolderFiles).mock.calls.length).toBe(before)
    expect(app.api.matchesFor('')).toBe(app.api.matchesFor('')) // the same rows, not a new list each time
  })

  it('control: another typed text, and a changed file list, are ranked', async () => {
    const app = await startApp('')
    const before = vi.mocked(matchFolderFiles).mock.calls.length
    expect(app.api.matchesFor('pDC12').map((f) => f.rel).slice(0, 2)).toEqual(['pDC12.gb', 'pDC120.gb'])
    expect(vi.mocked(matchFolderFiles).mock.calls.length).toBe(before + 1)

    env.disk.set('F:/plasmids/Big', { quick: complete(['only.gb']) })
    await act(async () => void (await app.api.rescan()))
    expect(app.api.matchesFor('').map((f) => f.rel)).toEqual(['only.gb'])
  })
})
