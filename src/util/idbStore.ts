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
  }
}
