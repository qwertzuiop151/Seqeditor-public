// In-memory localStorage polyfill for node-env vitest (BL-06 tests). Kept as a
// tiny .ts helper so multiple test files share one implementation.

export function installLocalStorageMock(): void {
  const map = new Map<string, string>()
  const mock: Storage = {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  }
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = mock
}
