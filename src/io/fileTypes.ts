// One source of truth for the file types the app can open (audit B8). The accepted-ext
// lists were maintained separately in OpenButton, the Workspace file input and quickOpen —
// they had already drifted (`.genbank`/`.seq` present in some, not others). Derive them all
// from here so they can't diverge when a new format is added.
//
// Routing (unchanged, lives at the call sites): `.seqdesign` → the Designer (openDesignFile); `.seqaln`, `.seqcloning` and `.seqgoldengate` → the window they were saved from
// (workspace/toolDocuments.ts); `.sbd` → client-side parseSbdBinary (openSbd); `.dna` → our own reader of the SnapGene packets (snapgeneDna); everything else → bio-parsers' anyToJson.

/** Sequence formats (open into a sequence window).
 *
 * `.ab1` is a Sanger TRACE file, and it opens like any other sequence: bio-parsers' `anyToJson`
 * (the route every file already takes) returns the base calls plus `chromatogramData` — base
 * calls, peak positions, Phred scores and the four dye traces — in exactly the field names OVE's
 * own chromatogram track reads. Nothing had to be parsed or converted for it; the extension was
 * simply not on this list. Saving is unaffected: `saveDoc` refuses to overwrite anything that is
 * not a GenBank path, so a trace file cannot be clobbered with GenBank text (issue #33's guard).
 *
 * `.fastq` / `.fq` (11.11.2026) are read by our own reader (io/fastq.ts), not by bio-parsers, and do
 * NOT open into a sequence window: a FASTQ file is reads, and opens as the reads window
 * (reads/FastqReadsView.tsx, routed in Workspace.openFileAtRange). They are on this list because the
 * list is what the app can open. */
const SEQUENCE_EXTS = ['.gb', '.gbk', '.genbank', '.fasta', '.fa', '.fastq', '.fq', '.dna', '.sbd', '.txt', '.seq', '.ab1'] as const

/** The Designer's native format (opens into a design window). */
const DESIGN_EXT = '.seqdesign'

/** A saved alignment window (opens into an alignment window, align/alignSession.ts). */
export const ALIGNMENT_EXT = '.seqaln'

/** A saved Custom cloning window (opens into that window, tools/cloning/cloningDocument.ts). */
export const CLONING_EXT = '.seqcloning'

/** A saved Golden Gate window (opens into that window, tools/goldengate/goldenGateDocument.ts). */
export const GOLDEN_GATE_EXT = '.seqgoldengate'

/** Everything the app can open. */
export const SUPPORTED_EXTS = [...SEQUENCE_EXTS, DESIGN_EXT, ALIGNMENT_EXT, CLONING_EXT, GOLDEN_GATE_EXT]

/** `accept=` string for a sequence-only file input (the legacy single-editor Open button). */
export const SEQUENCE_ACCEPT = SEQUENCE_EXTS.join(',')

/** `accept=` string for the workspace file input (sequences + designs). */
export const OPEN_ACCEPT = SUPPORTED_EXTS.join(',')

/** The same list without the dots — what a native OS dialog filter wants (issue #101). Derived
 *  here so the native dialog and the DOM input can never offer different formats. */
export const SUPPORTED_EXTS_BARE = SUPPORTED_EXTS.map((e) => e.replace(/^\./, ''))

/**
 * Issue #130: a JPEG opened as a construct — a window, seven rows of bases, no complaint. The
 * dialog's filter is a SUGGESTION (its "All files" row, a drag-and-drop, an Explorer double-click
 * and a file typed into the name box all walk straight past it), and bio-parsers picks a parser
 * from the extension and falls through to reading the bytes as a bare sequence, which never fails.
 *
 * So the list above has to be a RULE and not just a filter, and it is asked once, here.
 */
export function isSupportedFile(fileName: string): boolean {
  const name = fileName.toLowerCase()
  return SUPPORTED_EXTS.some((ext) => name.endsWith(ext))
}

/**
 * True for a SEQUENCE file: what the decode path (parseSequenceFile) and the library index read. The app also opens its own JSON
 * formats (.seqdesign, .seqaln, .seqcloning, .seqgoldengate) into their windows; read as a sequence, bio-parsers' header-less FASTA fallback took the letters of
 * the JSON as bases (whole-app review, packet 3).
 */
export function isSequenceFile(fileName: string): boolean {
  const name = fileName.toLowerCase()
  return SEQUENCE_EXTS.some((ext) => name.endsWith(ext))
}

/** Why a file of the app that is not a sequence was refused by the decode path: its extension is not a sequence format. */
export function notASequenceFileMessage(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return `${dot > 0 ? fileName.slice(dot).toLowerCase() : fileName} is not a sequence format. Sequence formats: ${SEQUENCE_EXTS.join(', ')}.`
}

/**
 * Why a file was refused, in the words of the check that refused it: the extension
 * is not one this program reads. It deliberately does NOT say "this is not DNA" — the bytes were
 * never looked at, and a message claiming more than was tested sends the next reader (and the next
 * agent) after the wrong thing.
 */
export function unsupportedFileMessage(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const ext = dot > 0 ? fileName.slice(dot).toLowerCase() : ''
  const formats = SUPPORTED_EXTS.join(', ')
  return ext
    ? `${ext} files cannot be opened. Supported formats: ${formats}.`
    : `${fileName} has no file extension; its format cannot be determined. Supported formats: ${formats}.`
}
