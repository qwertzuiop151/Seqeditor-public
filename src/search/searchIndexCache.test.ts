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
vi.mock('../util/idbStore', async () => {
  const { inMemoryIdbStore } = await import('../util/idbStoreInMemoryForTests')
  return { createIdbStore: () => inMemoryIdbStore(idb) }
})

import { chunkKey, folderSetKey, loadCachedIndex, saveCachedIndex } from './searchIndexCache'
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

// Stored in chunks (29.11.2026): an index of a whole drive (20,000 files, about 200 MB in memory) was ONE value, copied by IndexedDB on the main thread in one
// piece when it was saved and when the next session loaded it. Now a small head and chunks of at most 250 records (or two million bases).
describe('the stored index in chunks', () => {
  const rec = (i: number, bases = 4): SearchRecord => ({ folderIdx: 0, folderName: 'big', rel: `p${i}.gb`, displayName: `p${i}.gb`, comments: [], circular: true, length: bases, sequence: 'a'.repeat(bases), features: [] })
  const BIG = { __nativePath: 'F:/plasmids/big' }
  const OTHER = { __nativePath: 'F:/plasmids/other' }
  beforeEach(() => idb.clear())
  /** what the next session reads: the memory tier is taken by another folder set first */
  const readBack = async (folders: unknown[]) => {
    await saveCachedIndex(folderSetKey([OTHER]), { records: [], failed: [] }, 0)
    return loadCachedIndex(folderSetKey(folders))
  }

  it('cuts a large index into chunks of 250 records and reads it back whole and in order', async () => {
    const records = Array.from({ length: 600 }, (_, i) => rec(i))
    await saveCachedIndex(folderSetKey([BIG]), { records, failed: ['broken.gb'] }, 7)
    expect(idb.get(folderSetKey([BIG]))).toEqual({ savedAt: 7, failed: ['broken.gb'], chunks: 3 })
    expect((idb.get(chunkKey(folderSetKey([BIG]), 2)) as SearchRecord[]).length).toBe(100)
    const back = await readBack([BIG])
    expect(back?.records.map((r) => r.rel)).toEqual(records.map((r) => r.rel))
    expect(back?.failed).toEqual(['broken.gb'])
    expect(back?.savedAt).toBe(7)
  })

  it('closes a chunk once it holds two million bases (a genome is one record)', async () => {
    await saveCachedIndex(folderSetKey([BIG]), { records: [rec(0, 1_500_000), rec(1, 600_000), rec(2), rec(3)], failed: [] }, 1)
    expect((idb.get(folderSetKey([BIG])) as { chunks: number }).chunks).toBe(2)
    expect((idb.get(chunkKey(folderSetKey([BIG]), 0)) as SearchRecord[]).map((r) => r.rel)).toEqual(['p0.gb', 'p1.gb'])
  })

  it('a smaller index stored later leaves no chunk of the larger one behind', async () => {
    await saveCachedIndex(folderSetKey([BIG]), { records: Array.from({ length: 600 }, (_, i) => rec(i)), failed: [] }, 1)
    await saveCachedIndex(folderSetKey([BIG]), { records: [rec(0)], failed: [] }, 2)
    expect([...idb.keys()].filter((k) => k.startsWith(folderSetKey([BIG])))).toEqual([chunkKey(folderSetKey([BIG]), 0), folderSetKey([BIG])])
    expect((await readBack([BIG]))?.records.map((r) => r.rel)).toEqual(['p0.gb'])
  })

  it('an index with a chunk missing is not served (it is read again instead)', async () => {
    await saveCachedIndex(folderSetKey([BIG]), { records: Array.from({ length: 300 }, (_, i) => rec(i)), failed: [] }, 1)
    idb.delete(chunkKey(folderSetKey([BIG]), 1))
    expect(await readBack([BIG])).toBeNull()
  })

  it('the one value the same folder set had in schema 4 is deleted when it is stored again', async () => {
    const schema4 = folderSetKey([BIG]).replace(/^v\d+ /, 'v4 ')
    idb.set(schema4, { records: [rec(0)], failed: [], savedAt: 1 })
    await saveCachedIndex(folderSetKey([BIG]), { records: [rec(1)], failed: [] }, 2)
    expect(idb.has(schema4)).toBe(false)
  })

  it('control: an empty index is stored and read back as empty', async () => {
    await saveCachedIndex(folderSetKey([BIG]), { records: [], failed: [] }, 3)
    expect((await readBack([BIG]))?.records).toEqual([])
  })
})
