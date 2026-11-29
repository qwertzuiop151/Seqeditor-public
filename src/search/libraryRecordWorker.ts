// The library index parses its files HERE, off the main thread (29.11.2026). Read in the page, one feature-rich GenBank file of a whole-drive folder set held
// the page for 1.4 to 2.1 s in one piece (packaged app, 20,170 files: bio-parsers tidying tens of thousands of features, and its garbage), and the reading
// runs unasked at the start of the app, while the user may be typing. The page now only reads the bytes (through the main process) and receives the
// record, a copy made by the message, which holds none of the file text either.
import './libraryRecordWorkerGlobals'
import '../shimGlobal'
import { recordOfFile, type RecordOrigin } from './libraryRecordOfFile'
import type { SearchRecord } from './librarySearch'

export interface LibraryRecordRequest {
  id: number
  name: string
  bytes: ArrayBuffer
  origin: RecordOrigin
}

export type LibraryRecordReply = { id: number; record: SearchRecord } | { id: number; error: string }

self.onmessage = async (e: MessageEvent<LibraryRecordRequest>) => {
  const { id, name, bytes, origin } = e.data
  try {
    const record = await recordOfFile(new File([bytes], name), origin)
    self.postMessage({ id, record } satisfies LibraryRecordReply)
  } catch (err) {
    self.postMessage({ id, error: (err as Error)?.message || String(err) } satisfies LibraryRecordReply)
  }
}
