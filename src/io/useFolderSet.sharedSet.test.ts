// The general folder set is ONE set, whichever window changes it.
//
// Whole-app review 22.11.2026 (io-folders-quickopen-diagnostics-10). Quick-open and the Search library window
// each called useFolderSet with the general key and each kept its own copy, filled once from storage. A folder
// added in Search library was not in Quick-open for the rest of the session, and Quick-open's next add or remove
// wrote its own copy over the stored set: the folder was gone after the restart, while Search library still
// showed it.
//
// Two REAL useFolderSet instances are mounted here (react-dom on a container that does nothing: the hook renders
// nothing), with IndexedDB held in memory and the native folder picker answering from a queue.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const picks: string[] = []
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: { pickFolder: async () => picks.shift() ?? null },
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {}, // react-dom asks `instanceof window.HTMLIFrameElement` when it commits
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, picks }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY, getStoredPlasmidFolders, type QuickOpenFolder } from './quickOpen'
import { useFolderSet, type FolderSetApi } from './useFolderSet'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const names = (folders: readonly QuickOpenFolder[]) => folders.map((f) => f.name).join(',')

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })

const mounted: Array<() => Promise<void>> = []
/** One consumer of a folder set: the latest result of its hook, and every set it was told about. */
async function consumer(storeKey?: string): Promise<{ readonly api: FolderSetApi; told: string[] }> {
  const box = { api: null as FolderSetApi | null }
  const told: string[] = []
  function Probe() {
    box.api = useFolderSet((next) => void told.push(names(next)), storeKey)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  await act(async () => void (await new Promise((r) => setTimeout(r, 5)))) // the stored set is read
  mounted.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
    told,
  }
}
const add = (c: { api: FolderSetApi }, name: string) => {
  env.picks.push(`F:/plasmids/${name}`)
  return act(async () => void (await c.api.addFolder()))
}

beforeEach(() => {
  env.idb.clear()
  env.picks.length = 0
  env.idb.set(FOLDERS_KEY, [folder('A')])
})
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount()
})

describe('two consumers of the general folder set', () => {
  it('a folder added in one is in the other at once, and the other is told so it can list it', async () => {
    const quickOpen = await consumer()
    const library = await consumer()
    expect([names(quickOpen.api.folders), names(library.api.folders)]).toEqual(['A', 'A'])

    await add(library, 'B')
    expect(names(quickOpen.api.folders)).toBe('A,B')
    expect(quickOpen.told.at(-1)).toBe('A,B')
  })

  it('the next change in the other keeps it: nothing is written back from an older copy', async () => {
    const quickOpen = await consumer()
    const library = await consumer()
    await add(library, 'B')
    await add(quickOpen, 'C')
    expect(names(await getStoredPlasmidFolders())).toBe('A,B,C')
    expect([names(quickOpen.api.folders), names(library.api.folders)]).toEqual(['A,B,C', 'A,B,C'])

    await act(async () => void (await library.api.removeFolder(0)))
    expect(names(await getStoredPlasmidFolders())).toBe('B,C')
    expect(names(quickOpen.api.folders)).toBe('B,C')
  })

  it('a consumer that appears later starts from the set as it is now', async () => {
    const quickOpen = await consumer()
    await add(quickOpen, 'B')
    const library = await consumer()
    expect(names(library.api.folders)).toBe('A,B')
    expect(library.api.restored).toBe(true)
  })

  it('control: a set of its own (Golden Gate) is not touched by the general one, nor the other way round', async () => {
    const quickOpen = await consumer()
    const kit = await consumer('goldenGateFolders')
    expect(names(kit.api.folders)).toBe('')
    await add(kit, 'Kit')
    await add(quickOpen, 'B')
    expect([names(quickOpen.api.folders), names(kit.api.folders)]).toEqual(['A,B', 'Kit'])
    expect(kit.told.at(-1)).toBe('Kit')
  })
})
