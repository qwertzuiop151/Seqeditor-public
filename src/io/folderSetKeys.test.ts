// A module can keep a set of plasmid folders of its own (Golden Gate assembly: the plasmids that fit one another live in a folder of their own).
// Decided 2026-10-25: its folders are a set of their own and nothing is taken over from the general plasmid folders of Quick-open and Search library, which would bury the kit's plasmids under every other construct.
// So: a folder saved in one set is in no other set, a module's set starts empty however full the general set is, and the window asks for its
// folders through its own key, never through the general one.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => mem.get(k),
    set: async (k: string, v: unknown) => {
      mem.set(k, v)
    },
    delete: async (k: string) => {
      mem.delete(k)
    },
  }),
}))

import { FOLDERS_KEY, getStoredPlasmidFolders, savePlasmidFolders } from './quickOpen'
import { GOLDEN_GATE_FOLDERS_KEY } from '../tools/goldengate/goldenGateFolders'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:\\plasmids\\${name}` })

beforeEach(() => mem.clear())

describe('folder sets', () => {
  it('the Golden Gate set has a key of its own', () => {
    expect(GOLDEN_GATE_FOLDERS_KEY).not.toBe(FOLDERS_KEY)
  })

  it('a folder saved in the general set is not in the module set, and the other way round', async () => {
    await savePlasmidFolders([folder('lab')])
    await savePlasmidFolders([folder('GreenGate kit')], GOLDEN_GATE_FOLDERS_KEY)
    expect((await getStoredPlasmidFolders()).map((f) => f.name)).toEqual(['lab'])
    expect((await getStoredPlasmidFolders(GOLDEN_GATE_FOLDERS_KEY)).map((f) => f.name)).toEqual(['GreenGate kit'])
  })

  it('the module set starts empty however full the general set is: nothing is carried over', async () => {
    await savePlasmidFolders([folder('lab'), folder('institute')])
    expect(await getStoredPlasmidFolders(GOLDEN_GATE_FOLDERS_KEY)).toEqual([])
  })

  it('removing the last folder of the module set leaves the general set as it was', async () => {
    await savePlasmidFolders([folder('lab')])
    await savePlasmidFolders([folder('GreenGate kit')], GOLDEN_GATE_FOLDERS_KEY)
    await savePlasmidFolders([], GOLDEN_GATE_FOLDERS_KEY)
    expect((await getStoredPlasmidFolders()).map((f) => f.name)).toEqual(['lab'])
    expect(await getStoredPlasmidFolders(GOLDEN_GATE_FOLDERS_KEY)).toEqual([])
  })

  it('the old single-folder keys seed the general set only', async () => {
    mem.set('plasmidFolder', folder('legacy'))
    expect((await getStoredPlasmidFolders()).map((f) => f.name)).toEqual(['legacy'])
    expect(await getStoredPlasmidFolders(GOLDEN_GATE_FOLDERS_KEY)).toEqual([])
  })
})

describe('the Golden Gate window', () => {
  // a source guard: the window cannot be mounted in the node test environment
  const view = readFileSync(new URL('../tools/goldengate/GoldenGateView.tsx', import.meta.url), 'utf8')
  const search = readFileSync(new URL('../search/LibrarySearchView.tsx', import.meta.url), 'utf8')

  it('reads its folders through its own key', () => {
    expect(view).toMatch(/useLibraryIndex\(GOLDEN_GATE_FOLDERS_KEY[,)]/)
    expect(view).not.toMatch(/useLibraryIndex\(\s*\)/)
    expect(view).not.toContain('getStoredPlasmidFolders')
  })

  it('reads the files again every time it opens, behind the stored index (the product is built from the files as they are now)', () => {
    expect(view).toContain('useLibraryIndex(GOLDEN_GATE_FOLDERS_KEY, { rescanStoredIndex: true })')
    expect(search).not.toContain('rescanStoredIndex')
  })

  it('Search library keeps the general set', () => {
    expect(search).toMatch(/useLibraryIndex\(\s*\)/)
  })
})
