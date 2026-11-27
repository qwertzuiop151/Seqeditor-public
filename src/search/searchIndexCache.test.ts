// The cache key logic, and what the two tiers serve for a key. The key must distinguish different
// folder sets AND different orders of the same folders (a record holds its folder's index), so
// reopening the SAME folders in the same order hits the cache while anything else misses it.
//
// Whole-app review 22.11.2026 (search-reads-designer-18 and -19): the key was order-independent, so an
// index built for [A,B] was served to [B,A] and hits opened from the wrong folder; and its schema
// version had stood at 1 while the content of a record changed, so an index of an older build was
// served as it was.
import { beforeEach, describe, it, expect, vi } from 'vitest'

const idb = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => idb.get(k),
    set: async (k: string, v: unknown) => void idb.set(k, v),
    delete: async (k: string) => void idb.delete(k),
  }),
}))

import { folderSetKey, loadCachedIndex, saveCachedIndex } from './searchIndexCache'
import type { SearchRecord } from './librarySearch'

const A = { __nativePath: 'F:/plasmids/shared' }
const B = { __nativePath: 'F:/plasmids/mine' }

describe('folderSetKey', () => {
  const web = { name: 'shared', kind: 'directory' }

  // inverted 22.11.2026 (was: "is identical for the same folders in any order")
  it('differs for the same folders in another order: a record holds the INDEX of its folder', () => {
    expect(folderSetKey([A, B])).not.toBe(folderSetKey([B, A]))
  })

  it('differs when the folder set differs', () => {
    expect(folderSetKey([A])).not.toBe(folderSetKey([A, B]))
    expect(folderSetKey([A])).not.toBe(folderSetKey([B]))
  })

  it('uses the native path for Electron folders and the name for web handles', () => {
    expect(folderSetKey([A])).toContain('F:/plasmids/shared')
    expect(folderSetKey([web])).toContain('shared')
  })

  it('is stable (same input → same key)', () => {
    expect(folderSetKey([A, B])).toBe(folderSetKey([A, B]))
  })

  it('carries a schema version, so a change of what a record holds invalidates old caches', () => {
    expect(folderSetKey([A])).toMatch(/^v\d+ /)
  })
})

describe('what is served for a folder set', () => {
  const record = (folderIdx: number, rel: string): SearchRecord => ({ folderIdx, folderName: folderIdx ? 'mine' : 'shared', rel, displayName: rel, comments: [], circular: true, length: 4, sequence: 'acgt', features: [] })
  beforeEach(() => idb.clear())

  it('the index built for [A,B] is not served to [B,A], where its folder indices would point at the other folder', async () => {
    await saveCachedIndex(folderSetKey([A, B]), { records: [record(0, 'pA1.gb'), record(1, 'pB1.gb')], failed: [] }, 1)
    await saveCachedIndex(folderSetKey([B]), { records: [record(0, 'pB1.gb')], failed: [] }, 2) // the set after A was removed; this also replaces the memory tier
    expect(await loadCachedIndex(folderSetKey([B, A]))).toBeNull()
    expect((await loadCachedIndex(folderSetKey([A, B])))?.records.map((r) => `${r.folderIdx}:${r.rel}`)).toEqual(['0:pA1.gb', '1:pB1.gb'])
  })

  it('an index an older build stored (schema 1, records read as linear) is not served', async () => {
    // exactly what the builds with schema 1 wrote for two folders: `v1 ` and the ids, sorted
    // (folders of their own: the cache keeps its last index in memory, across the tests of this file)
    const C = { __nativePath: 'F:/plasmids/old-one' }
    const D = { __nativePath: 'F:/plasmids/old-two' }
    idb.set(`v1 ${[D.__nativePath, C.__nativePath].sort().join('\n')}`, { records: [{ ...record(0, 'pDC126f.gb'), circular: false }], failed: [], savedAt: 1 })
    expect(await loadCachedIndex(folderSetKey([C, D]))).toBeNull()
    expect(await loadCachedIndex(folderSetKey([D, C]))).toBeNull()
  })
})
