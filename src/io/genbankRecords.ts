// A GenBank file may hold SEVERAL records (LOCUS ... //, LOCUS ... //), for example an NCBI download with several
// records selected. This program opens the FIRST record as the construct. The others are not shown, and they must
// not be lost: the file is the user's, and a save writes back to it.
//
// Whole-app review 22.11.2026: the whole file text was remembered as the source of the one opened record, and after
// any base edit the save rebuilt the file from that record alone. Records 2..n were deleted from the file on Ctrl+S.
//
// So the text is split once, at open: the first record is what the parser and the source-preserving save work on,
// and everything behind it travels beside the document untouched and is written back behind the first record.

const RECORD_END = /^\/\/[ \t]*\r?$/m
const RECORD_START = /^LOCUS[ \t]/m

/**
 * The first record of GenBank text and whatever follows it.
 * `rest` is '' unless ANOTHER record (a LOCUS line) follows the first `//` line: a single record keeps its text
 * whole, trailing blank lines included, so a file with one record is byte for byte what it was.
 */
export function splitFirstGenbankRecord(text: string): { first: string; rest: string } {
  const end = RECORD_END.exec(text)
  if (!end) return { first: text, rest: '' }
  let cut = end.index + end[0].length
  if (text[cut] === '\n') cut += 1 // the line break that ends the `//` line belongs to the first record
  const rest = text.slice(cut)
  return RECORD_START.test(rest) ? { first: text.slice(0, cut), rest } : { first: text, rest: '' }
}

/** How many records the text behind the first one holds (0 for none). */
export function countGenbankRecords(rest: string): number {
  return (rest.match(/^LOCUS[ \t]/gm) ?? []).length
}

/** The saved text of the first record with the untouched further records behind it. */
export function withTrailingGenbankRecords(firstRecordText: string, rest: string | undefined): string {
  if (!rest) return firstRecordText
  if (/\n$/.test(firstRecordText)) return firstRecordText + rest
  // A rebuilt record may end without a line break; use the one the following records use.
  return firstRecordText + (/\r\n/.test(rest) ? '\r\n' : '\n') + rest
}
