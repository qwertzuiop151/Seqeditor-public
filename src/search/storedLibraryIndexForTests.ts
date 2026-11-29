// The stored library index as tests put it in place and read it back, in the Map that stands in for IndexedDB (util/idbStoreInMemoryForTests.ts), in the
// layout the app stores (searchIndexCache.storedIndexEntries: a head and chunks). One definition for every test of the index.
import { chunkKey, storedIndexEntries, type CachedIndex } from './searchIndexCache'
import type { SearchRecord } from './librarySearch'

/** Put `index` in place as the stored index of the folder set `key`, as a session before this one stored it. */
export function putStoredIndex(map: Map<string, unknown>, key: string, index: CachedIndex): void {
  for (const [k, v] of storedIndexEntries(key, index)) map.set(k, v)
}

/** The records stored for the folder set `key`, in order; undefined when nothing is stored. */
export function storedIndexRecords(map: Map<string, unknown>, key: string): SearchRecord[] | undefined {
  const head = map.get(key) as { chunks?: number } | undefined
  if (!head || !Number.isInteger(head.chunks)) return undefined
  return Array.from({ length: head.chunks! }, (_, i) => (map.get(chunkKey(key, i)) as SearchRecord[] | undefined) ?? []).flat()
}
