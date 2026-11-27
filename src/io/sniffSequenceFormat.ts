// Decide a text sequence file's REAL format from its CONTENT, because the extension lies.
//
// bio-parsers' anyToJson dispatches purely on the file extension, and one of its mappings is
// wrong for the way this lab actually gets files: `.seq` is routed unconditionally to the JBEI
// XML parser (anyToJson.js — `/^(seq)$/.test(ext)`), while NCBI's "Send to → File → GenBank"
// download for a nucleotide record IS named `<accession>.seq` and contains plain GenBank text.
// Opening NC_001284.2.seq therefore died with "XML is not valid jbei format" (issue #73) — a
// message about a format the file never claimed to be.
//
// The fix is not to guess better inside anyToJson but to hand it a filename whose extension
// matches what the bytes say. Sniffing beats extending the extension table: the next tool that
// invents an extension is handled too, and a genuine JBEI `.seq` still routes to JBEI.

/** What the first bytes of a text sequence file identify it as. */
export type SequenceTextFormat = 'genbank' | 'fasta' | 'jbei' | 'xml' | 'unknown'

/**
 * Extensions whose bio-parsers dispatch does NOT reliably identify the format. Only these are
 * sniffed — a `.gb`/`.fasta` is left alone so a mislabelled-but-working file keeps working.
 */
export const AMBIGUOUS_TEXT_EXTENSIONS: ReadonlySet<string> = new Set(['seq'])

/** Lower-case extension without the dot ('' when the name has none). */
export function fileExtension(fileName: string): string {
  const base = fileName.slice(fileName.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

// Only the head matters, and reading it bounded keeps this cheap for the library indexer, which
// runs it over every file in a folder.
const HEAD_BYTES = 4096

/**
 * Identify a text sequence file from its leading content. Returns 'unknown' rather than a guess
 * when nothing matches — the caller then lets bio-parsers try its own genbank/fasta fallbacks.
 */
export function sniffSequenceFormat(text: string): SequenceTextFormat {
  const head = text.slice(0, HEAD_BYTES)
  // A BOM survives NCBI downloads often enough to be worth stripping before the first-char test.
  const trimmed = head.replace(/^﻿/, '').trimStart()
  if (!trimmed) return 'unknown'
  if (trimmed.startsWith('>')) return 'fasta'
  if (/^LOCUS\b/i.test(trimmed)) return 'genbank'
  if (trimmed.startsWith('<')) {
    // The same two markers anyToJson itself uses to recognise JBEI inside a `.xml`.
    return head.includes('seq:seq') && head.includes('jbei') ? 'jbei' : 'xml'
  }
  return 'unknown'
}

// The extension anyToJson dispatches on for each format. 'unknown' maps to NO extension on
// purpose: that is anyToJson's fallback branch, which tries GenBank then FASTA and orders them by
// the first non-whitespace character — a better last resort than forcing one parser.
const EXTENSION_FOR: Record<SequenceTextFormat, string | null> = {
  genbank: 'gb',
  fasta: 'fasta',
  jbei: 'seq',
  xml: 'xml',
  unknown: null,
}

/**
 * The filename to hand bio-parsers so its extension dispatch lands on what the CONTENT is.
 * Returns null when the name already routes correctly (nothing to override).
 */
export function correctedFileName(fileName: string, text: string): string | null {
  const ext = fileExtension(fileName)
  if (!AMBIGUOUS_TEXT_EXTENSIONS.has(ext)) return null
  const format = sniffSequenceFormat(text)
  const wanted = EXTENSION_FOR[format]
  if (wanted === ext) return null
  const base = ext ? fileName.slice(0, fileName.length - ext.length - 1) : fileName
  return wanted ? `${base}.${wanted}` : base
}
