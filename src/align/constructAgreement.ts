// Issue #108.1 — HOW WELL, AND WHERE, DOES A READ AGREE WITH THE CONSTRUCT?
//
// NOT to be confused with `view/readAgreement.ts`, which is about a COLUMN across all reads
// (coverage, unanimous disagreement). This file is about ONE READ against the construct.
//
// NOTHING IS EVER REJECTED HERE, and that is the whole design (2026-08-27: SeqMan Pro
// discards such reads automatically; here every read is shown and the user decides). SeqMan Pro
// decides whether a read may JOIN A CONTIG, so it drops what fails. This app does something else:
// it verifies a clone against a construct the user already has on screen. A read that disagrees is
// the finding, not the noise — dropping it would remove the very thing the run was started for.
// So these are LABELS. Every read is aligned, every read is drawn, and the numbers say what to
// think of it.
//
// The three quantities are SeqMan Pro's own vocabulary, taken from the clean-room reconstruction in
// docs/inherited-seqaligner/, because they are the ones that separate the cases that actually occur
// — measured on the eight real KFI reads against pDC070 plus an unrelated random control
// (dev/align-verify/seqman-acceptance-census.mjs):
//
//                          worst 50 bp window   longest match run   gaps per kb
//   4 clean clones              88 - 98 %          1046 - 1241        0.0 - 2.4
//   4 diverged clones               38 %            629 -  790      132   - 139
//   unrelated 1000 bp               20 %                    11      370
//
// Two things follow, and both are why this file holds no filter:
//   * the LONGEST MATCH RUN is what tells garbage from a diverged clone — 11 against 629 and up,
//     a factor of sixty, while the window identity of the random sequence (20 %) is only half a
//     step from a real diverged read (38 %).
//   * SeqMan's own join rule (>= 80 % in every window) would have thrown away four of the
//     eight real reads. As a verdict it is worse than saying nothing.
import { formatNumber } from '../util/formatNumber'

export interface ReadAgreement {
  /** Columns of the overlap — the read's first aligned base to its last, end gaps excluded. */
  overlap: number
  /** The WORST rolling 50-column window, in percent. SeqMan judges by the worst, not the average. */
  worstWindow: number
  /** Longest run of consecutive agreeing columns. Low = this is not the same molecule. */
  longestMatchRun: number
  /** Gap columns per kb of overlap. Clean Sanger ~0-3; a diverged stretch two orders higher. */
  gapsPerKb: number
  /**
   * Where the agreement is worst, as 0-based column indices INTO THE ALIGNMENT, or null when the
   * read is clean throughout. This is the sentence a clone report wants — "everything matches
   * except between here and here" — instead of a count of separate indels.
   */
  worstRegion: { from: number; to: number } | null
  /**
   * The same region in CONSTRUCT coordinates, 1-based inclusive — what the sentence prints. A column
   * index means nothing to the reader; "between 1,515 and 1,932" can be found on the map.
   */
  worstRegionRef: { from: number; to: number } | null
}

/** SeqMan Pro's window size and its Minimum Match % default. Used to LABEL, never to drop. */
export const AGREEMENT_WINDOW = 50
export const LOW_AGREEMENT_PCT = 80
/** SeqMan Pro's Match Size default. A read below this does not look like this construct at all. */
export const MIN_MATCH_RUN = 25

/**
 * Both strings are the alignment rows, same length. Returns null when the read covers nothing.
 */
export function readAgreement(refAligned: string, readAligned: string): ReadAgreement | null {
  let first = 0
  let last = readAligned.length - 1
  while (first < readAligned.length && readAligned[first] === '-') first++
  while (last >= first && readAligned[last] === '-') last--
  if (last < first) return null

  // COLUMNS THAT ARE A GAP IN BOTH ROWS ARE SKIPPED. In a multi-read alignment they exist only
  // because ANOTHER read carries an insertion there; for this read and this construct there is
  // nothing in them, so they are neither agreement nor disagreement. Counting them as disagreement
  // (the first version did) gave four clean KFI test reads, 99.4-99.9 % identical, the sentence
  // "matches except across 169 columns (worst 50 bp window 44 %)" — the 108 insertion columns of the
  // four diverged clones, charged to reads that have none (audit 2026-10-10,
  // dev/align-verify/read-agreement-in-msa-census.mjs). `cols` maps back to alignment columns.
  const cols: number[] = []
  for (let c = first; c <= last; c++) if (!(refAligned[c] === '-' && readAligned[c] === '-')) cols.push(c)
  const overlap = cols.length
  if (overlap <= 0) return null

  // agree[i] for the i-th overlap column: a real base on both strands, and the same one.
  const agree: number[] = new Array(overlap)
  let gapCols = 0
  for (let i = 0; i < overlap; i++) {
    const r = refAligned[cols[i]]
    const q = readAligned[cols[i]]
    if (r === '-' || q === '-') gapCols++
    agree[i] = r !== '-' && q !== '-' && r === q ? 1 : 0
  }

  let longestMatchRun = 0
  let run = 0
  for (let i = 0; i < overlap; i++) {
    run = agree[i] ? run + 1 : 0
    if (run > longestMatchRun) longestMatchRun = run
  }

  // Rolling window. A read shorter than the window is judged over what there is of it — reporting
  // "0 %" because it is short would be a statement about the length, not about the agreement.
  const w = Math.min(AGREEMENT_WINDOW, overlap)
  let sum = 0
  for (let i = 0; i < w; i++) sum += agree[i]
  let worst = sum
  let worstAt = 0
  for (let i = w; i < overlap; i++) {
    sum += agree[i] - agree[i - w]
    if (sum < worst) {
      worst = sum
      worstAt = i - w + 1
    }
  }
  const worstWindow = (100 * worst) / w

  // The worst REGION, not just the worst window: extend while windows stay below the threshold, so
  // one diverged stretch is reported as one stretch.
  let worstRegion: { from: number; to: number } | null = null
  if (worstWindow < LOW_AGREEMENT_PCT) {
    let lo = worstAt
    let hi = worstAt + w - 1
    const windowPct = (at: number) => {
      let s = 0
      for (let i = at; i < at + w; i++) s += agree[i]
      return (100 * s) / w
    }
    while (lo - 1 >= 0 && windowPct(lo - 1) < LOW_AGREEMENT_PCT) lo--
    while (hi + 1 < overlap && hi + 2 - w >= 0 && windowPct(hi + 2 - w) < LOW_AGREEMENT_PCT) hi++
    worstRegion = { from: cols[lo], to: cols[hi] }
  }

  return {
    overlap,
    worstWindow: Math.round(worstWindow * 10) / 10,
    longestMatchRun,
    gapsPerKb: Math.round((gapCols / (overlap / 1000)) * 10) / 10,
    worstRegion,
    worstRegionRef: worstRegion ? refSpan(refAligned, worstRegion.from, worstRegion.to) : null,
  }
}

/** Alignment columns [fromCol, toCol] → the construct bases they contain, 1-based inclusive. */
function refSpan(refAligned: string, fromCol: number, toCol: number): { from: number; to: number } | null {
  let pos = 0
  let start = 0
  let end = 0
  for (let c = 0; c <= toCol && c < refAligned.length; c++) {
    if (refAligned[c] === '-') continue
    pos++
    if (c >= fromCol && start === 0) start = pos
    end = pos
  }
  return start === 0 ? null : { from: start, to: end }
}

/**
 * One sentence for the read's row. Never "rejected" — the strongest thing it says is that the read
 * does not look like this construct, which is an ANSWER the user acts on, not a reason to hide it.
 */
export function describeAgreement(a: ReadAgreement | null): string | null {
  if (!a) return null
  if (a.longestMatchRun < MIN_MATCH_RUN) {
    return `does not match this construct (longest agreeing stretch ${a.longestMatchRun} bp)`
  }
  if (a.worstRegion) {
    // WHERE, in construct coordinates — "across 499 columns" was alignment bookkeeping, and the
    // reader's next step is to find the stretch on the map (newcomer audit 2026-10-10).
    const at = a.worstRegionRef
    const where = at ? `between ${formatNumber(at.from)} and ${formatNumber(at.to)}` : 'over one stretch'
    return `differs from the construct ${where} (worst 50 bp: ${a.worstWindow} % agree)`
  }
  return null
}
