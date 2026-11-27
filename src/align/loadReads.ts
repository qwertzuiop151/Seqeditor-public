// Turning files the user picked into reads an alignment can use.
//
// Everything here goes through routes the app already has: `pickFilesNatively` for the dialog
// (issue #101 — a hidden <input type=file> opens NOTHING on the institute machine) and
// bio-parsers' `anyToJson` for the parsing, which returns a Sanger trace's base calls, Phred
// scores and four dye channels without any format work of ours. FASTQ is the exception: it is
// read by io/fastq.ts, the same reader the open path uses.
import { pickFilesNatively } from '../io/pickFiles'
import { anyToJson } from '@teselagen/bio-parsers'
import { mottTrim } from './mottTrim'
import { isFastqFileName, parseFastq, phredScores, type FastqRecord } from '../io/fastq'
import { formatNumber } from '../util/formatNumber'
import type { TraceData } from './view/types'

/** What the aligner and the view need per read. */
export interface LoadedRead {
  id: string
  name: string
  fileName: string
  /** Mott-trimmed, forward orientation — what the aligner is given. */
  sequence: string
  /** Phred per base of `sequence`, index-aligned, or null for a read without quality (FASTA). */
  quality: number[] | null
  traceData: TraceData | null
  rawLength: number
  trimStart: number
  trimEnd: number
}

/** Extensions offered for reads. FASTA/GenBank are allowed because a read is not always a trace.
 *  FASTQ since 30.10.2026: whole-plasmid sequencing delivers the contig as .fastq beside .fasta,
 *  .ab1 and .gbk, and it parsed fine but the dialog did not offer it. */
export const READ_EXTS = ['ab1', 'fasta', 'fa', 'fastq', 'fq', 'gb', 'gbk', 'seq', 'txt']

/**
 * Whether a file NAME is one of the read formats. The dialog filters by these extensions, but a
 * DROP takes whatever is dragged in, and bio-parsers falls back to reading any text as a bare
 * sequence: the CSV, HTML, TSV and VCF files of a sequencing provider's zip all came back as "reads"
 * of letters (measured 30.10.2026 on a WPS zip). So both routes ask this first.
 */
export function isReadFileName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot > 0 && READ_EXTS.includes(name.slice(dot + 1).toLowerCase())
}

/** The name a read is listed under: its whole file name. WITH the extension, because a sequencing
 *  provider delivers one contig as `_contig.fasta` and `_contig.fastq`, which differ in nothing else
 *  (measured in the packaged window: two identical rows); it also says which format the read is. */
export function readNameOf(fileName: string): string {
  return fileName
}

/** The refusal for a file that is not a read, naming what was tested: the extension. */
export function notAReadMessage(name: string): string {
  return `${name}: not a read file (accepted: ${READ_EXTS.map((e) => '.' + e).join(', ')})`
}

let nextId = 0

/** A read id unique in this app session — also for reads restored from a saved alignment, whose
 *  stored ids were counted in a different session and would collide with reads added now. */
export function newReadId(): string {
  return `read-${nextId++}`
}

/** True when the parsed chromatogram carries signal to draw: channels AND peak positions. */
export function hasTrace(cd: Partial<Chromatogram> | undefined | null): cd is Chromatogram {
  return !!cd && (cd.aTrace?.length ?? 0) > 0 && (cd.basePos?.length ?? 0) > 0
}

interface Chromatogram {
  baseCalls: string[]
  basePos: number[]
  qualNums: number[]
  aTrace: number[]
  tTrace: number[]
  gTrace: number[]
  cTrace: number[]
}

/**
 * Parse one picked file into its reads: one per record. Rejects with a message naming the file — a
 * batch of eight is normal, and "one of them failed" without saying which is not an answer.
 *
 * EVERY RECORD IS A READ (review 2026-11-03). A FASTA or FASTQ may hold several reads (a provider's
 * whole order in one file), and only the first used to be taken, the rest dropped without a word
 *. A file with one record keeps the plain file name; with several, each read is
 * named after the file and its record.
 */
export async function parseReadFile(file: File): Promise<LoadedRead[]> {
  // FASTQ goes through the app's own reader (io/fastq.ts, 11.11.2026). bio-parsers' route read a
  // `.fq` as FASTA (header and quality letters became "bases"), refused a whole file over one N,
  // and built a per-base trace object for every record: 5.9 GB for a 62 MB sequencing run.
  if (isFastqFileName(file.name)) {
    let records: FastqRecord[]
    try {
      records = parseFastq(await file.text())
    } catch (e) {
      throw new Error(`${file.name}: ${e instanceof Error ? e.message : String(e)}`)
    }
    return readsFromFastqRecords(file.name, records)
  }
  const out = await anyToJson(file, { acceptParts: true })
  return readsFromParsedRecords(file.name, Array.isArray(out) ? out : [out])
}

/**
 * The most reads this window takes from ONE file. It draws one row and one pill per read, so the
 * file of a sequencing run (91,641 reads in the case that prompted this, 11.11.2026) would stall the
 * whole app with every other open window in it. NOT a measured capacity: a bound that tells a batch
 * of reads from a run. Such a file is refused with its count named, never cut down to the first N
 * (part of a file shown as the file is a wrong answer).
 */
export const MAX_READS_PER_FILE = 2000

/** The refusal for a file holding more reads than the window takes. */
export function tooManyReadsMessage(fileName: string, count: number): string {
  return `${fileName}: ${formatNumber(count)} reads. This window shows one row per read and takes at most ${formatNumber(MAX_READS_PER_FILE)} reads from one file.`
}

/** The records of one FASTQ file -> its reads (the pure half of the FASTQ route). */
export function readsFromFastqRecords(fileName: string, records: FastqRecord[]): LoadedRead[] {
  const usable = records.filter((r) => r.sequence.length > 0)
  if (!usable.length) throw new Error(`${fileName}: the file contains no sequence`)
  if (usable.length > MAX_READS_PER_FILE) throw new Error(tooManyReadsMessage(fileName, usable.length))
  return usable.map((rec, i) =>
    readFromRecord(fileName, usable.length === 1 ? readNameOf(fileName) : `${fileName} (${rec.name || `record ${i + 1}`})`, {
      sequence: rec.sequence,
      chromatogramData: { qualNums: phredScores(rec.quality) },
    }),
  )
}

/** bio-parsers' result for one file -> its reads (the pure half of `parseReadFile`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readsFromParsedRecords(fileName: string, out: any[]): LoadedRead[] {
  const recs = out.filter(Boolean)
  const usable = recs.filter((r) => r?.success && r.parsedSequence?.sequence)
  if (!usable.length) {
    const rec = recs[0]
    if (rec?.success && rec.parsedSequence) throw new Error(`${fileName}: the file contains no sequence`)
    const why = (rec?.messages ?? []).join('; ') || 'unrecognised format'
    throw new Error(`${fileName}: ${why}`)
  }
  if (usable.length > MAX_READS_PER_FILE) throw new Error(tooManyReadsMessage(fileName, usable.length))
  return usable.map((rec, i) =>
    readFromRecord(
      fileName,
      usable.length === 1 ? readNameOf(fileName) : `${fileName} (${rec.parsedSequence.name || `record ${i + 1}`})`,
      rec.parsedSequence as { name?: string; sequence?: string; chromatogramData?: Chromatogram },
    ),
  )
}

function readFromRecord(
  fileName: string,
  name: string,
  parsed: { name?: string; sequence?: string; chromatogramData?: Partial<Chromatogram> },
): LoadedRead {
  // U is read as T: an RNA-spelled read would otherwise mismatch at every T of the construct.
  const full = (parsed.sequence ?? '').toUpperCase().replace(/U/g, 'T')

  const cd = parsed.chromatogramData
  const quality = cd?.qualNums ?? null

  // Only a read WITH quality can be trimmed; a FASTA read is taken whole, which is right — there
  // is nothing to judge its ends by.
  const [trimStart, trimEnd] = quality ? mottTrim(quality) : [0, full.length]

  // A trace only where there IS one. A FASTQ arrives with a chromatogram object carrying base calls
  // and qualities but empty channels and no peak positions; turning that into traceData drew an
  // empty chromatogram under the read. Its qualities still trim it, above.
  const traceData: TraceData | null = hasTrace(cd)
    ? {
        A: cd.aTrace,
        T: cd.tTrace,
        G: cd.gTrace,
        C: cd.cTrace,
        peaks: cd.basePos.slice(trimStart, trimEnd),
        preTrimPeaks: cd.basePos.slice(0, trimStart),
        postTrimPeaks: cd.basePos.slice(trimEnd),
        traceTrimStart: cd.basePos[trimStart] ?? 0,
        traceTrimEnd: cd.basePos[trimEnd - 1] ?? cd.aTrace.length,
      }
    : null

  return {
    id: newReadId(),
    // The FILE name, not the name inside the file (30.10.2026): a GenBank read was listed as
    // "plasmid" (its LOCUS) and a FASTA read under its whole header line, so the four files of one
    // clone could not be told apart. For an .ab1 the two were the same anyway.
    name,
    fileName,
    sequence: full.slice(trimStart, trimEnd),
    quality: quality ? quality.slice(trimStart, trimEnd) : null,
    traceData,
    rawLength: full.length,
    trimStart,
    trimEnd,
  }
}

export interface PickReadsResult {
  reads: LoadedRead[]
  /** Files that could not be parsed, with the reason — reported, never dropped in silence. */
  failed: string[]
  /**
   * The native dialog does not exist here (web build) and the caller must click its own hidden
   * input instead. NOT an error, and not "the user picked nothing": `null` from `pickFilesNatively`
   * means "this route does not exist", which is why it is a separate flag rather than an empty
   * list. The first version of this window reported it as a message and left the user stuck.
   */
  noNativeDialog: boolean
}

/** `accept=` for the fallback input — the same list the native filter offers, so the two routes
 *  can never disagree about what may be picked. */
export const READ_ACCEPT = READ_EXTS.map((e) => '.' + e).join(',')

/** Ask for read files and parse them. Returns an empty list when the user cancels. */
export async function pickAndParseReads(): Promise<PickReadsResult> {
  const files = await pickFilesNatively({
    purpose: 'sequencing-reads',
    title: 'Add sequencing reads',
    extensions: READ_EXTS,
    filterName: 'Sequencing reads',
    multi: true,
  })
  if (files === null) return { reads: [], failed: [], noNativeDialog: true }
  return { ...(await parseReadFiles(files)), noNativeDialog: false }
}

export async function parseReadFiles(files: File[]): Promise<{ reads: LoadedRead[]; failed: string[] }> {
  const reads: LoadedRead[] = []
  const failed: string[] = []
  for (const f of files) {
    if (!isReadFileName(f.name)) {
      failed.push(notAReadMessage(f.name))
      continue
    }
    try {
      reads.push(...(await parseReadFile(f)))
    } catch (e) {
      failed.push(e instanceof Error ? e.message : String(e))
    }
  }
  return { reads, failed }
}
