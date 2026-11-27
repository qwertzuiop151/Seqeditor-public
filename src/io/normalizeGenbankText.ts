// Repair the ONE GenBank dialect on this machine that bio-parsers cannot read: a record whose bases
// are introduced by a line of carets ("^^") and then written as raw, unnumbered text instead of a
// standard ORIGIN block. Found by the fidelity audit (docs/plans/SeqEditor_GenBank-Fidelity_Plan.md)
// in 7 of the 188 GenBank files here — and those 7 are EXACTLY the 7 that failed, in two shapes:
//
//   * 5 files have no ORIGIN line at all -> genbankToJson THROWS
//     ("Cannot destructure property 'inclusive1BasedStart' of 'options2'"), so the construct cannot
//     be opened at all. Among them the E. coli genome.
//   * 2 files do have ORIGIN, immediately followed by "^^" and the raw bases -> the parser reports
//     "No sequence detected" and the record comes out as `LOCUS ... 0 bp`. Silent, and worse than
//     the crash: it looks like it worked.
//
// All 7 carry /dnas_title, i.e. they were written by DNASTAR software — the program this app
// replaces, which makes them precisely the files a user migrating here will open first. Note that
// most DNASTAR exports are FINE (48 others have a proper ORIGIN), so this is one export path, not
// "DNASTAR is broken".
//
// This is NOT issue #73. There the file extension routed GenBank text to the wrong parser
// (sniffSequenceFormat fixed that); here the right parser gets the right text and dies on its shape.
//
// The repair happens in OUR layer on purpose: bio-parsers is a third-party library, and a patched
// bundle is silently lost by `git pull` (only `npm install` re-applies patches).

/** A line of two or more carets, alone: DNASTAR's separator before the raw bases. */
const CARET_MARKER = /^\^{2,}[ \t]*$/

/**
 * GenBank fidelity S4 — rejoin a qualifier value that was wrapped over several lines, BEFORE the
 * parser gets to do it.
 *
 * GenBank wraps a long value at a space and drops that space, so the lines must be rejoined WITH a
 * space. bio-parsers concatenates them bare, which silently welds two words together:
 * `/note="...analysis using` + `gene prediction method: ..."` came back as
 * "...analysis usinggene prediction method: ...". Measured in CP028685.1.seq: 140 of 5743
 * occurrences of "Protein Homology" mangled, and it is why 135 keys inside note values went missing
 * from the audit. Not a rare shape — it hits any note longer than one line.
 *
 * `/translation` is the exception: a protein is wrapped mid-word on purpose and must be joined
 * WITHOUT a space, or every wrapped translation gains stray spaces.
 */
const NO_SPACE_QUALIFIERS = new Set(['translation'])

export function joinWrappedQualifiers(lines: string[]): string[] {
  const out: string[] = []
  let currentQualifier: string | null = null
  for (const line of lines) {
    const qualifier = /^\s{15,}\/([A-Za-z_0-9]+)=?/.exec(line)
    if (qualifier) {
      currentQualifier = qualifier[1]
      out.push(line)
      continue
    }
    // A continuation line: deeply indented, not a new qualifier, and we are inside one.
    const isContinuation = currentQualifier !== null && /^\s{15,}\S/.test(line) && !line.trimStart().startsWith('/')
    if (!isContinuation) {
      // A feature key, a header line or a blank: whatever it is, no qualifier is open any more.
      if (!/^\s{15,}/.test(line)) currentQualifier = null
      out.push(line)
      continue
    }
    const glue = NO_SPACE_QUALIFIERS.has(currentQualifier!) ? '' : ' '
    out[out.length - 1] = out[out.length - 1].replace(/\s+$/, '') + glue + line.trimStart()
  }
  return out
}

/** Anything that may legally appear in a sequence: IUPAC codes plus the gap character. */
const BASE_CHARS = /[A-Za-z-]/

export interface GenbankNormalizeResult {
  text: string
  /** What was repaired, for the caller to report. Empty when the text was already standard. */
  repairs: string[]
}

/**
 * Format bases as a standard GenBank ORIGIN body: a right-aligned 1-based position in 9 columns,
 * then up to six space-separated blocks of ten.
 */
export function formatOriginBlock(sequence: string): string {
  const lines: string[] = []
  for (let i = 0; i < sequence.length; i += 60) {
    const row = sequence.slice(i, i + 60)
    const blocks: string[] = []
    for (let j = 0; j < row.length; j += 10) blocks.push(row.slice(j, j + 10))
    lines.push(`${String(i + 1).padStart(9, ' ')} ${blocks.join(' ')}`)
  }
  return lines.join('\n')
}

/**
 * Turn the caret dialect into standard GenBank. Returns the text unchanged (and no repairs) when
 * the marker is absent, so this is safe to run on every file: it can only fire on a shape that is
 * already unreadable.
 *
 * Multi-record files are handled record by record — a file may hold several `LOCUS ... //` blocks
 * and only one of them may be affected.
 */
export function normalizeGenbankText(text: string): GenbankNormalizeResult {
  const repairsPre: string[] = []
  // S4 runs on EVERY GenBank text, not only the caret dialect: a wrapped qualifier value is the
  // normal case, and joining it without the space GenBank dropped welds two words together.
  if (/^\s{15,}\S/m.test(text)) {
    const joined = joinWrappedQualifiers(text.split(/\r\n|\r|\n/)).join('\n')
    if (joined !== text) {
      repairsPre.push('rejoined wrapped qualifier values with the space GenBank drops at the wrap')
      text = joined
    }
  }
  if (!text.includes('^^')) return { text, repairs: repairsPre }

  // Split on ANY line ending. Two of the seven affected files end their lines with a LONE CR (the
  // old Mac convention: 136 lone CRs and a single CRLF in pDC003_1.seq), so a `\r?\n` split leaves
  // the whole header as one giant line with the marker buried inside it — the repair then silently
  // does nothing, which is exactly what happened on the first run.
  const lines = text.split(/\r\n|\r|\n/)
  const markerAt = lines.findIndex((l) => CARET_MARKER.test(l))
  if (markerAt < 0) return { text, repairs: repairsPre }

  const repairs: string[] = [...repairsPre]
  const out: string[] = []
  let i = 0
  while (i < lines.length) {
    if (!CARET_MARKER.test(lines[i])) {
      out.push(lines[i])
      i++
      continue
    }
    // Everything from here to the record terminator is the sequence, however it is wrapped.
    i++
    let bases = ''
    while (i < lines.length && lines[i].trim() !== '//') {
      for (const ch of lines[i]) if (BASE_CHARS.test(ch)) bases += ch
      i++
    }
    const terminator = i < lines.length ? lines[i] : '//'
    i++

    // A bare `ORIGIN` may already sit above the marker (2 of the 7 files); drop it so we do not
    // emit two, and drop trailing blanks so the block starts cleanly.
    while (out.length && out[out.length - 1].trim() === '') out.pop()
    if (out.length && /^ORIGIN\b/.test(out[out.length - 1])) out.pop()

    out.push('ORIGIN')
    if (bases) out.push(formatOriginBlock(bases))
    out.push(terminator.trim() === '//' ? '//' : '//')
    repairs.push(`sequence written after a "^^" marker instead of an ORIGIN block (${bases.length} bases recovered)`)
  }

  return { text: out.join('\n'), repairs }
}
