// An empty stored folder set is the user's answer; the single folder of a pre-FB-25 profile does not come back.
//
// Whole-app review packet 3, io-folders-quickopen-diagnostics-07: after every folder chip was removed, `[]` was stored, read back as
// "nothing stored" (`arr && arr.length`), and the one-time migration returned the legacy single folder on every start.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const idb = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => idb.get(k),
    set: async (k: string, v: unknown) => void idb.set(k, v),
    delete: async (k: string) => void idb.delete(k),
  }),
}))

import { getStoredPlasmidFolders, savePlasmidFolders } from './quickOpen'

beforeEach(() => {
  idb.clear()
  ;(globalThis as Record<string, unknown>).window = { seqEditorNative: { pickFolder: async () => null, listFolder: async () => ({ files: [] }), readFile: async () => ({}) } }
})

describe('getStoredPlasmidFolders with a legacy single folder in the profile', () => {
  it('returns the empty set the user left, not the legacy folder', async () => {
    idb.set('plasmidFolderPath', 'D:\\OldSingleFolder')
    await savePlasmidFolders([])
    expect(await getStoredPlasmidFolders()).toEqual([])
  })

  it('control: a profile that never stored a set is migrated once from the legacy folder', async () => {
    idb.set('plasmidFolderPath', 'D:\\OldSingleFolder')
    const got = await getStoredPlasmidFolders()
    expect(got.map((f) => (f as { __nativePath?: string }).__nativePath)).toEqual(['D:\\OldSingleFolder'])
  })
})
