// An IdbStore (util/idbStore.ts) over a Map, for tests: the node test environment has no IndexedDB. Every test that replaces createIdbStore uses this one,
// so a new method of the store is given to all of them at once (29.11.2026: setMany/getMany for the stored library index).
//
//   vi.mock('../util/idbStore', async () => {
//     const { inMemoryIdbStore } = await import('../util/idbStoreInMemoryForTests')
//     return { createIdbStore: () => inMemoryIdbStore(env.idb) }
//   })
import type { IdbStore } from './idbStore'

export function inMemoryIdbStore(map: Map<string, unknown>): IdbStore {
  return {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    set: async (key, value) => void map.set(key, value),
    delete: async (key) => void map.delete(key),
    setMany: async (entries, remove = []) => {
      for (const [key, value] of entries) map.set(key, value)
      for (const key of remove) map.delete(key)
    },
    getMany: async <T>(keys: readonly string[]) => keys.map((key) => map.get(key) as T | undefined),
  }
}
