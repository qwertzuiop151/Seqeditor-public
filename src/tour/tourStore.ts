// Which tours were shown: remembered in the profile (localStorage), so a tour starts by itself ONCE and never again; "Show tours again" in the Help window
// clears the list. A tour is marked as seen the moment it starts (a tour that is closed halfway, or interrupted, does not come back by itself).
// Never throws: a profile without storage shows a tour once per run, which is the safe side.

const KEY = 'seqeditor.tour.seen.v1'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const inMemory = new Set<string>()

function storageOf(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function read(storage: StorageLike | null): Set<string> {
  if (!storage) return inMemory
  try {
    const v: unknown = JSON.parse(storage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function hasSeen(id: string, storage: StorageLike | null = storageOf()): boolean {
  return read(storage).has(id)
}

export function markSeen(id: string, storage: StorageLike | null = storageOf()): void {
  const seen = read(storage)
  seen.add(id)
  if (!storage) return
  try {
    storage.setItem(KEY, JSON.stringify([...seen]))
  } catch {
    /* a full or blocked store: the tour comes again next run, nothing is lost */
  }
}

export function resetSeen(storage: StorageLike | null = storageOf()): void {
  if (!storage) {
    inMemory.clear()
    return
  }
  try {
    storage.removeItem(KEY)
  } catch {
    /* as above */
  }
}
