// In-memory localStorage polyfill for node-env vitest (BL-06 tests). Kept as a
// tiny .ts helper so multiple test files share one implementation.

/**
 * A `Storage` that keeps its items in `map`, answering as a browser's localStorage does (a value is stored as a string, a missing key reads as null). A test that wants to read or seed
 * what is stored holds the Map and hands it in: `vi.stubGlobal('localStorage', memoryStorage(store))` in a `beforeEach` (with `store.clear()` where the store lives across the tests)
 * and `vi.unstubAllGlobals()` in an `afterEach`.
 */
export function memoryStorage(map: Map<string, string> = new Map()): Storage {
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  }
}

export function installLocalStorageMock(): void {
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = memoryStorage()
}
