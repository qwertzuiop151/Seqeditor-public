// FASTQ: the one reader for the format, shared by the reads window a FASTQ file opens as
// (reads/FastqReadsView.tsx), the alignment window's reads (align/loadReads.ts) and the readers that
// want one sequence of a file (io/parseSequenceFile.ts).
//
// WHY NOT bio-parsers' own `fastqToJson` (measured 11.11.2026, dev/fastq/bio-parsers-fastq-baseline-probe.mjs):
// it is reached for the extension `fastq` only (a `.fq` falls through to the GenBank/FASTA guessers),
// it THROWS for the whole file on one base outside ACGT (an N is ordinary in a read), on a "+" line
// that repeats the read's name (the older spelling of the format) and on a blank line between
// records, it reads a sequence wrapped over several lines as several records, and it builds a
// per-base trace object for every base of every record, which a sequencing run of ~10^5 reads does
// not survive. This reader does none of that: pure, one pass over the text, a record is three strings.
//
// THE FORMAT, as read here (Cock et al. 2010, Nucleic Acids Res 38:1767):
//   @name            the rest of the line is the read's name
//   SEQUENCE         one line or several; letters only (IUPAC nucleotide codes, either case)
//   +  or  +name     the separator; whatever follows the "+" is not read
//   QUALITY          as many characters as the sequence has bases, over as many lines as it takes;
//                    Phred + 33 (Sanger, Illumina 1.8 and later, Nanopore, PacBio)
// The quality is read BY LENGTH, never by looking for the next "@": "@" is itself a quality
// character (Phred 31), so a quality line may begin with it.
//
// Checked against a program that shares no code with this one (Biopython's FastqGeneralIterator):
// dev/fastq/fastq-reader-export-app-answers.mjs + dev/fastq/fastq-reader-verify-biopython.py.

export interface FastqRecord {
  /** The header line without its "@". */
  name: string
  /** The bases as the file spells them (case kept), without line breaks. */
  sequence: string
  /** The quality string, one Phred+33 character per base of `sequence`. */
  quality: string
}

/** Extensions read as FASTQ (without the dot). */
export const FASTQ_EXTS = ['fastq', 'fq'] as const

/** Whether a file NAME carries a FASTQ extension. */
export function isFastqFileName(name: string): boolean {
  const lower = name.toLowerCase()
  return FASTQ_EXTS.some((e) => lower.endsWith('.' + e))
}

/** Phred scores of a quality string (Phred + 33). */
export function phredScores(quality: string): number[] {
  const out = new Array<number>(quality.length)
  for (let i = 0; i < quality.length; i++) out[i] = quality.charCodeAt(i) - 33
  return out
}

// IUPAC nucleotide codes, either case. Anything else in a sequence line (a digit, a gap, a "*") is
// not a base, and a file carrying one is refused with the place named rather than read past.
const NOT_A_BASE = /[^ACGTUNRYSWKMBDHVacgtunryswkmbdhv]/
// A Phred+33 character is printable ASCII from "!" (0) to "~" (93).
const NOT_A_QUALITY = /[^!-~]/

function refusal(record: number, line: number, what: string): Error {
  return new Error(`Not a valid FASTQ file: record ${record} (line ${line}) ${what}.`)
}

/**
 * Every record of a FASTQ text, in file order. Throws with the record and line of the first thing
 * that is not FASTQ; nothing is skipped and nothing is repaired. Blank lines between records and a
 * byte-order mark are not content and are passed over.
 */
export function parseFastq(text: string): FastqRecord[] {
  const out: FastqRecord[] = []
  const n = text.length
  let pos = n > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0
  let lineNo = 0

  /** The next line without its line ending (LF or CRLF) and without trailing blanks; null at the end. */
  const nextLine = (): string | null => {
    if (pos >= n) return null
    let end = text.indexOf('\n', pos)
    if (end === -1) end = n
    let stop = end
    while (stop > pos) {
      const c = text.charCodeAt(stop - 1)
      if (c === 13 || c === 32 || c === 9) stop--
      else break
    }
    const line = text.slice(pos, stop)
    pos = end + 1
    lineNo++
    return line
  }

  for (;;) {
    let header = nextLine()
    while (header !== null && header === '') header = nextLine()
    if (header === null) break
    const record = out.length + 1
    const headerLine = lineNo
    if (header.charCodeAt(0) !== 64) throw refusal(record, headerLine, 'does not begin with "@"')

    // Sequence: every line up to the "+" line. A sequence line cannot begin with "+".
    let sequence = ''
    let line = nextLine()
    while (line !== null && line.charCodeAt(0) !== 43) {
      sequence = sequence === '' ? line : sequence + line
      line = nextLine()
    }
    if (line === null) throw refusal(record, headerLine, 'has no "+" line; the file ends inside the record')
    const bad = NOT_A_BASE.exec(sequence)
    if (bad) throw refusal(record, headerLine, `carries "${bad[0]}" in its sequence, which is no nucleotide code`)

    // Quality: by length. An empty sequence has an empty quality (its line, if any, is a blank line).
    let quality = ''
    while (quality.length < sequence.length) {
      const q = nextLine()
      if (q === null)
        throw refusal(record, headerLine, `has ${quality.length} quality characters for ${sequence.length} bases; the file ends inside the record`)
      quality = quality === '' ? q : quality + q
    }
    if (quality.length !== sequence.length)
      throw refusal(record, headerLine, `has ${quality.length} quality characters for ${sequence.length} bases`)
    if (NOT_A_QUALITY.test(quality)) throw refusal(record, headerLine, 'carries a character in its quality line that is no Phred+33 code')

    out.push({ name: header.slice(1), sequence, quality })
  }
  return out
}
