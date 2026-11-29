// A file of a library folder made into its search record, by the worker of the library index (libraryRecordWorker.ts) where one can run, else in the page.
// Same function either way (libraryRecordOfFile.recordOfFile), so the same record. The pattern of the other workers of the app (enzymes/universeCutsites.ts):
// `new Worker` does not throw for a module that cannot load, so the first failure switches to the page for good, and the files waiting in the worker are
// read again in the page rather than lost.
import { withQuietParserWarnings } from '../io/quietParserWarnings'
import { recordOfFile, type RecordOrigin } from './libraryRecordOfFile'
import type { SearchRecord } from './librarySearch'
import type { LibraryRecordReply, LibraryRecordRequest } from './libraryRecordWorker'

interface Waiting {
  file: File
  origin: RecordOrigin
  resolve: (r: SearchRecord) => void
  reject: (e: Error) => void
}

let worker: Worker | null = null
let workerFailed = false
let nextId = 1
// The worker stays for the session. Its heap after the reading of a whole drive (renderer private bytes about 1 GB) is given back within 15 s whether or
// not it is ended when idle (29.11.2026, packaged app: 1,072 -> 330 MB kept, 933 -> 331 MB ended after 3 s), so it is not ended.
const waiting = new Map<number, Waiting>()

/**
 * In the page: the parser's warnings stay quiet (a folder read in the background, issue #156), and the record is COPIED: the strings the parser cut out of
 * the file keep the whole file text alive, and the index is resident for the session (29.11.2026, 1,149 records: 100 KB per record as parsed, 31 KB as
 * copied; 0.07 ms per record). A record from the worker is such a copy already.
 */
async function recordInPage(file: File, origin: RecordOrigin): Promise<SearchRecord> {
  return structuredClone(await withQuietParserWarnings(() => recordOfFile(file, origin)))
}

function getWorker(): Worker | null {
  if (worker) return worker
  if (workerFailed || typeof Worker === 'undefined') return null
  try {
    worker = new Worker(new URL('./libraryRecordWorker.ts', import.meta.url), { type: 'module' })
  } catch {
    workerFailed = true
    return null
  }
  worker.onmessage = (e: MessageEvent<LibraryRecordReply>) => {
    const w = waiting.get(e.data.id)
    waiting.delete(e.data.id)
    if (!w) return
    if ('record' in e.data) w.resolve(e.data.record)
    else w.reject(new Error(e.data.error))
  }
  worker.onerror = () => {
    worker = null
    workerFailed = true
    const left = [...waiting.values()]
    waiting.clear()
    for (const w of left) recordInPage(w.file, w.origin).then(w.resolve, w.reject)
  }
  return worker
}

/** The search record of `file`. Rejects when the file cannot be read as a construct. */
export async function readLibraryRecord(file: File, origin: RecordOrigin): Promise<SearchRecord> {
  const w = getWorker()
  if (!w) return recordInPage(file, origin)
  const bytes = await file.arrayBuffer()
  return new Promise<SearchRecord>((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { file, origin, resolve, reject })
    // the worker may have failed while the bytes were read: then the page reads this file too
    if (!worker) {
      waiting.delete(id)
      recordInPage(file, origin).then(resolve, reject)
      return
    }
    worker.postMessage({ id, name: file.name, bytes, origin } satisfies LibraryRecordRequest, [bytes])
  })
}
