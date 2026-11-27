// Put every gap in its LEFTMOST equivalent position (issue: G11 in the inherited SeqAligner
// roadmap, docs/inherited-seqaligner/).
//
// WHY THIS IS NOT COSMETIC. In a homopolymer or a short repeat, the same indel can be written in
// several ways that score identically — `A--TTT` and `--ATTT` are the same two sequences with the
// same score. Which one comes out depends on the traceback, and therefore on things as small as a
// sequencing error two bases away. Measured on pDC070 position 3149, in `GGTG[GTT]TTTTTTG`: with
// clean reads all four placed the 3 bp gap in the same columns; with the ordinary 0.5 % error rate
// ONE read placed it six bases further left. Because the old consensus row did not let gaps vote
// — a column is only `-` when NO covering read has a base there — that single dissenter erased the
// deletion from the consensus entirely, although every read carried it. A real deletion, invisible.
// (That consensus row was removed on 2026-08-18, issue #104 — the reference is the only baseline
// now. What survives is the reason two reads must not spell one deletion two ways: the difference
// count and the minimap both read columns, so a split deletion reads as two findings.)
//
// The remedy is the field standard (`bcftools norm`, GATK LeftAlignIndels): shift each gap as far
// left as it can go WITHOUT changing the alignment's score, so equivalent placements collapse onto
// one column and reads stop disagreeing about something they agree on.

/**
 * Can the gap run at columns [s, e) in `gapRow` move one column left?
 *
 * Only when the move is score-neutral: the base leaving the gap on the right must be aligned to the
 * same base it was aligned to on the left, i.e. `other[s-1] === other[e-1]`. That is exactly the
 * left-alignment condition — without it, shifting would turn a match into a mismatch and silently
 * change the alignment rather than rewrite it.
 */
function canShiftLeft(gapRow: string[], other: string, s: number, e: number, coveredFirst: number): boolean {
  if (s < 1) return false
  // Never shift INTO the free end-gap region. GATK states the same constraint for reads: it may
  // "left-align into match cigar elements but not into clips" (AlignmentUtils.leftAlignIndels,
  // `maxShift = element.getOperator().isAlignment() ? element.getLength() : 0`). End gaps cost
  // nothing here, so a gap pushed into them stops being an indel and becomes a shorter alignment.
  if (s - 1 <= coveredFirst) return false
  // Never shift one indel PAST another. GATK merges colliding indels; we simply stop, which is the
  // conservative half of the same rule — a placement that cannot be reached is never canonical.
  if (gapRow[s - 1] === '-') return false
  if (other[s - 1] === '-' || other[e - 1] === '-') return false // both rows must carry a base
  return other[s - 1] === other[e - 1]
}

/**
 * Left-normalise every gap run in ONE row, leaving the other untouched.
 * Returns the rewritten row; the alignment length and both underlying sequences are unchanged.
 */
function normaliseRow(gapRow: string, other: string, coveredFirst: number, coveredLast: number): string {
  const row = [...gapRow]
  // Left to right: an earlier run is settled before a later one can be pushed into it, so one pass
  // in this order reaches the fixed point.
  let i = 0
  while (i < row.length) {
    if (row[i] !== '-') { i++; continue }
    let s = i
    let e = i + 1
    while (e < row.length && row[e] === '-') e++
    // Only runs lying WHOLLY inside the covered region are indels at all. One that touches either
    // boundary is an end gap — the equivalent of a soft clip — and is left exactly where it is.
    // Missing this cost the first version its correctness: it walked KFI556's TRAILING end gap
    // leftwards, carrying the read's last two bases 1750 columns to the right and dropping the
    // score from 2457 to 1579, while every single step looked locally legal.
    if (s <= coveredFirst || e > coveredLast) { i = Math.max(e, i + 1); continue }
    // An insertion that touches a deletion (or the other way round) is ONE event, a deletion-insertion
    // (HGVS "delins"): construct bases replaced by other bases. It has no shifted equivalent; its
    // canonical form is the one with the longest matching flanks, which is what the aligner wrote.
    // Shifting the two halves on their own rotates the insertion through the left flank and leaves
    // flank bases standing BETWEEN insertion and deletion, matched to the inserted bases' tail, so the
    // junction moves by however many of the far end's bases happen to repeat the flank. pDK590
    // (16.11.2026): three reads crossing into the same foreign DNA after ...GTCTAAAA (construct 797)
    // were drawn as crossing after ...GTCTA (794), because their insert ended in AAA.
    if (other[e] === '-' || other[s - 1] === '-') { i = Math.max(e, i + 1); continue }
    // Walk this run as far left as the score allows. The row is inspected as an ARRAY rather than
    // re-joined per step — joining inside the loop turns a linear pass into a quadratic one, and
    // these rows are 11 000 columns long on a whole plasmid.
    while (canShiftLeft(row, other, s, e, coveredFirst)) {
      row[e - 1] = row[s - 1]
      row[s - 1] = '-'
      s--
      e--
    }
    i = Math.max(e, i + 1)
  }
  return row.join('')
}

/**
 * Left-normalise the gaps of a pairwise alignment, in both rows.
 *
 * Deletions (gaps in the query) and insertions (gaps in the reference) are handled the same way and
 * independently: a column can only hold a gap in one of the two rows, so normalising one row cannot
 * invalidate the other's condition.
 */
export function leftNormalizeGaps(refAligned: string, queryAligned: string): [string, string] {
  // The covered region: the first and last column where BOTH rows carry a base. Outside it the
  // alignment is end gaps, which are free and therefore not indels (see canShiftLeft).
  let coveredFirst = 0
  while (coveredFirst < refAligned.length &&
         (refAligned[coveredFirst] === '-' || queryAligned[coveredFirst] === '-')) coveredFirst++
  let coveredLast = refAligned.length - 1
  while (coveredLast >= 0 &&
         (refAligned[coveredLast] === '-' || queryAligned[coveredLast] === '-')) coveredLast--

  const query = normaliseRow(queryAligned, refAligned, coveredFirst, coveredLast)
  const ref = normaliseRow(refAligned, query, coveredFirst, coveredLast)
  return [ref, query]
}
