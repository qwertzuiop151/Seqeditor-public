// A minimal typed key/value store on IndexedDB, promisified.
//
// Two of these existed, byte-for-byte the same apart from the database name: quickOpen's folder
// handles and the library search's index cache. The TWO-DATABASE split is deliberate (the search
// cache must be clearable without touching the folder handles, and the two version separately) —
// the duplicated wrapper around it was not.
//
// Deliberately tiny: one object store per database, no migrations beyond "create the store if it
// is missing". Anything more and this would want a real library.

/** A promisified key/value view over one IndexedDB object store. */
export interface IdbStore {
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  /**
   * Several values in ONE transaction (all or nothing), written one after another: a put copies its value on the main thread the moment it is issued, so each
   * value is copied in a task of its own and a large set of values does not hold the page in one piece. `remove` is deleted in the same transaction.
   */
  setMany(entries: ReadonlyArray<readonly [string, unknown]>, remove?: readonly string[]): Promise<void>
  /** Several values in ONE transaction, read one after another; each is turned back into a value in a task of its own. */
  getMany<T>(keys: readonly string[]): Promise<(T | undefined)[]>
}

export function createIdbStore(dbName: string, storeName: string, version = 1): IdbStore {
  const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, version)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })

  const run = <T>(mode: IDBTransactionMode, body: (store: IDBObjectStore, done: (v: T) => void, fail: (e: unknown) => void) => void): Promise<T> =>
    openDb().then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          const tx = db.transaction(storeName, mode)
          body(tx.objectStore(storeName), resolve, reject)
        }),
    )

  return {
    get: <T>(key: string) =>
      run<T | undefined>('readonly', (store, done, fail) => {
        const r = store.get(key)
        r.onsuccess = () => done(r.result as T | undefined)
        r.onerror = () => fail(r.error)
      }),
    set: (key, value) =>
      run<void>('readwrite', (store, done, fail) => {
        store.put(value, key)
        // Resolve on TRANSACTION complete, not on request success: the write is not durable until
        // the transaction commits.
        store.transaction.oncomplete = () => done(undefined)
        store.transaction.onerror = () => fail(store.transaction.error)
      }),
    delete: (key) =>
      run<void>('readwrite', (store, done, fail) => {
        store.delete(key)
        store.transaction.oncomplete = () => done(undefined)
        store.transaction.onerror = () => fail(store.transaction.error)
      }),
    // The next request is issued from the success of the one before: that keeps the transaction alive and puts the copying of each value in its own task.
    // The connection is closed with the transaction (the single-value calls above leave theirs open, as they always have).
    setMany: (entries, remove = []) =>
      openDb().then(
        (db) =>
          new Promise<void>((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite')
            const store = tx.objectStore(storeName)
            let i = 0
            const next = () => {
              if (i < entries.length) {
                const [key, value] = entries[i++]
                store.put(value, key).onsuccess = next
              } else for (const key of remove) store.delete(key)
            }
            tx.oncomplete = () => {
              db.close()
              resolve()
            }
            tx.onerror = tx.onabort = () => {
              db.close()
              reject(tx.error)
            }
            next()
          }),
      ),
    getMany: <T>(keys: readonly string[]) =>
      openDb().then(
        (db) =>
          new Promise<(T | undefined)[]>((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly')
            const store = tx.objectStore(storeName)
            const out: (T | undefined)[] = []
            const next = () => {
              if (out.length >= keys.length) return
              const r = store.get(keys[out.length])
              r.onsuccess = () => {
                out.push(r.result as T | undefined)
                next()
              }
            }
            tx.oncomplete = () => {
              db.close()
              resolve(out)
            }
            tx.onerror = tx.onabort = () => {
              db.close()
              reject(tx.error)
            }
            next()
          }),
      ),
  }
}
