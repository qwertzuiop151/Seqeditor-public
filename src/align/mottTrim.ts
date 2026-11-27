// Mott's trimming: the stretch of a Sanger read worth aligning.
//
// A base caller reports a Phred score per base, and both ends of a read are typically noise. Mott's
// algorithm gives every base a score relative to a cutoff and keeps the highest-scoring contiguous
// run — so a short dip inside a good read survives, while a long bad tail is cut.
//
// THE PER-BASE SCORE IS THE PUBLISHED ONE (issue #108.2, 2026-08-27: changed to the
// standard). phred/phrap, and Biopython's `_abi_trim`, score a base by
//
//     limit − P(error)   with   P(error) = 10^(−q/10)
//
// This app previously used `q − cutoff`, ported from SeqAligner's `mott_trim`. The two differ in
// kind: the linear form's REWARD per base is unbounded (a Q55 base is worth +35, as much as
// thirty-five Q19 bases cost) while its PENALTY is capped at the cutoff, so one stretch of very high
// scores can drag an arbitrarily bad tail along behind it. The published form bounds both sides —
// at most `limit` in favour, at most `limit − 1` against. Measured on a constructed read (700 bp
// clean core, then 500 bp of alternating Q55/Q4): the old form kept all 1199 bases including 249
// sub-Q20 miscalls, the published one cuts at 701.
//
// THE CUTOFF IS AN ERROR PROBABILITY, NOT A PHRED SCORE, and getting that wrong is worth recording
// because it looked reasonable and was measured to be ruinous. The old parameter was Phred 20 (the
// lab's setting), and carrying that number across into the new formula as 10^(−20/10) = 0.01 makes
// the worst base cost 99× what the best base earns: on the real .ab1 archive the retained stretch
// of pDC002_I_f collapsed from 468 bases to 21. The published parameter is an error-probability
// LIMIT whose standard value is 0.05 — the same number Biopython uses — where the ratio is 19× and
// the break-even base is Q13. A parameter's NAME travels between two models; its value does not.
export const DEFAULT_TRIM_LIMIT = 0.05

/** The error probability a Phred score stands for. Q20 → 0.01, i.e. one wrong base in a hundred. */
export function errorProbability(phred: number): number {
  return Math.pow(10, -phred / 10)
}

/**
 * @param quality per-base Phred scores
 * @param limit   error-probability cutoff; a base scores in its own favour while its error
 *                probability is below this. 0.05 (≈ Q13) is the published default.
 * @returns `[start, end)` over `quality` — the whole read when nothing scores above the cutoff,
 *          which is deliberate: refusing to trim is better than returning an empty read.
 */
export function mottTrim(quality: number[], limit = DEFAULT_TRIM_LIMIT): [number, number] {
  let maxSum = 0
  let running = 0
  let segStart = 0
  let bestStart = 0
  let bestEnd = 0

  for (let i = 0; i < quality.length; i++) {
    running += limit - errorProbability(quality[i])
    if (running < 0) {
      running = 0
      segStart = i + 1
    } else if (running > maxSum) {
      maxSum = running
      bestStart = segStart
      bestEnd = i + 1
    }
  }

  return bestEnd > bestStart ? [bestStart, bestEnd] : [0, quality.length]
}
