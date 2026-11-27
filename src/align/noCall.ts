// A base call that is no evidence for or against the construct: `N`.
//
// The ONE rule for the aligner's per-read statistics (alignReads.pairwiseStats, ported from SeqAligner main.py) and for what the
// alignment panel counts and marks (reference-row difference count, Overview), so the read row cannot say "0 mismatches" while the
// reference row says "1 difference" for the same N (whole-app review, align-view-09).
export function isNoCall(base: string | undefined): boolean {
  return base === 'N'
}
