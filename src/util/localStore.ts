// One localStorage wrapper. enzymeStorage, fontSize and feedback each hand-rolled the same
// "access localStorage behind try/catch, degrade to a fallback when unavailable/quota" logic
// (enzymeStorage even re-inlined its own readJSON in getStoredFilter). This is the shared
// version — JSON helpers for objects/arrays, string helpers for bare-string values.

/** localStorage, or undefined if the environment forbids access (SSR / privacy mode). */
function ls(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Read a raw string value; `fallback` on missing key or any access error. */
export function readString(key: string, fallback = ''): string {
  const store = ls()
  if (!store) return fallback
  try {
    return store.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

/** Write a raw string value (no-op if storage is unavailable / over quota). */
export function writeString(key: string, value: string): void {
  const store = ls()
  if (!store) return
  try {
    store.setItem(key, value)
  } catch {
    /* quota / unavailable — non-fatal */
  }
}

/** Remove a key (no-op if storage is unavailable). */
export function removeKey(key: string): void {
  const store = ls()
  if (!store) return
  try {
    store.removeItem(key)
  } catch {
    /* unavailable — non-fatal */
  }
}

/** Read + JSON.parse a value; `fallback` on missing key or any parse/access error. */
export function readJSON<T>(key: string, fallback: T): T {
  const store = ls()
  if (!store) return fallback
  try {
    const raw = store.getItem(key)
    if (raw == null) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** JSON.stringify + write a value (no-op if storage is unavailable / over quota). */
export function writeJSON(key: string, value: unknown): void {
  writeString(key, JSON.stringify(value))
}
