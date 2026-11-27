// One localStorage key as a value that a view can SUBSCRIBE to: the key is the one place the value lives, a view reads it through React's `useSyncExternalStore(stored.subscribe, stored.read)` and
// holds no copy of it in state. Everything that writes the key goes through `write`, which tells every subscriber of this page (the browser's `storage` event reaches OTHER documents only, never
// the one that wrote, so it cannot do that); a write by another document of the same profile (a second window of the app) is told by that event. Used for the names the user gave the oligos
// (cloning/primerNames.ts), the enzymes a plan may use and whether the oligo list is open (both in the Custom cloning window).
import { readString, writeString } from './localStore'

export interface StoredKey {
  /** The stored text, '' where there is none or storage is not available. */
  read: () => string
  /** Stores `text` and tells every subscriber of this page (also where it is the text that was there). */
  write: (text: string) => void
  /** Tells `onChange` after every write of this page and every write by another document; returns the way to stop. */
  subscribe: (onChange: () => void) => () => void
}

export function storedKey(key: string): StoredKey {
  const listeners = new Set<() => void>()
  return {
    read: () => readString(key),
    write(text) {
      writeString(key, text)
      // the listeners as they were when the write was made: one that stops while it is told must not change who is told
      Array.from(listeners).forEach((onChange) => onChange())
    },
    subscribe(onChange) {
      listeners.add(onChange)
      const onStorage = (e: StorageEvent) => {
        if (e.key === null || e.key === key) onChange()
      }
      globalThis.addEventListener?.('storage', onStorage)
      return () => {
        listeners.delete(onChange)
        globalThis.removeEventListener?.('storage', onStorage)
      }
    },
  }
}
