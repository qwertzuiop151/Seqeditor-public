// The ONE way a file of a library folder becomes a SearchRecord: parse it (io/parseSequenceFile) and keep what the search reads (librarySearch.toSearchRecord).
// The reading of the library index runs it in a worker (libraryRecordWorker.ts, through libraryRecordReader.ts) and, where no worker can run, in the page;
// both call this, so both give the same record.
import { parseSequenceFile } from '../io/parseSequenceFile'
import { toSearchRecord, type SearchRecord } from './librarySearch'

/** Where a record's file sits in the folder set (folder number and path inside it), as the record carries it. */
export interface RecordOrigin {
  folderIdx: number
  folderName: string
  rel: string
  displayName: string
}

/** Parse `file` into its search record. Throws when the file is not a construct that can be read (the reading counts it as unreadable). */
export async function recordOfFile(file: File, origin: RecordOrigin): Promise<SearchRecord> {
  return toSearchRecord(await parseSequenceFile(file), origin)
}
