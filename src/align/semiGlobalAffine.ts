// THE APP'S ALIGNER: semi-global pairwise alignment with affine gap costs (Gotoh, 3 matrices), end
// gaps free on BOTH sequences at BOTH ends — the configuration SeqAligner's Python backend uses
// (BioPython PairwiseAligner, mode=global, match +2 / mismatch -1 / open -2 / extend -0.5, all eight
// end-gap scores 0).
//
// (It began as a throw-away prototype to measure whether a TypeScript port could reproduce
// BioPython at all, and its header said so for a day after it became the real thing.)
//
// VERIFIED, and by what: the optimal SCORE is confirmed by parasail — a separate C/SIMD
// implementation sharing no code with this one — on all eight real reads against pDC070, exactly
// (dev/align-verify/parasail-score-oracle.py). The recurrence is separately checked against an
// independent top-down formulation, and every returned alignment is re-scored from its own strings
// (dev/align-verify/alignment-invariants.mjs). The character-for-character golden master against
// BioPython pins the TIE-BREAK order on top of that; it is a regression pin, not the correctness
// argument — KFI560 alone has ~1.5e17 co-optimal alignments. See
// docs/plans/SeqEditor_Alignment-Verification_Plan.md.
//
// SINCE 2026-11-03 it is no longer run over the whole construct per read: the anchor-chain core
// (anchorChain.ts, anchoredAlign.ts) places the read by exact anchors and calls this aligner only
// between anchors (global), at the read's ends (local start / end), as the full optimum in a window
// round the placement of a read without a structural finding, and over the whole construct for a read
// with no usable anchor at all.

export interface AffineScores {
  match: number
  mismatch: number
  gapOpen: number // charged once when a gap starts (negative)
  gapExtend: number // charged per gap column, including the first (negative)
}

export const SEQALIGNER_SCORES: AffineScores = {
  match: 2,
  mismatch: -1,
  gapOpen: -2,
  gapExtend: -0.5,
}

export interface PairAlignment {
  score: number
  refAligned: string
  queryAligned: string
  /** Where the scored alignment begins and ends, in (ref, query) bases consumed: everything before
   *  `start` and after `end` is a free end gap (or, with a local end, a soft clip). */
  start?: { i: number; j: number }
  end?: { i: number; j: number }
}

// Traceback states.
const M = 0 // ref[i] aligned to query[j]
const IX = 1 // gap in the QUERY (ref consumed)
const IY = 2 // gap in the REFERENCE (query consumed)
const START = 3 // a local alignment begins here (nothing before it is scored)

const NEG = -Infinity

/**
 * Gotoh with free end gaps on both sequences.
 *
 * GAP COST CONVENTION — measured, not assumed. BioPython charges `open_gap_score` for the FIRST
 * gap column and `extend_gap_score` for each FURTHER one: a gap of length L costs
 * `gapOpen + (L-1) * gapExtend`, NOT `gapOpen + L * gapExtend`. The first run of this prototype used
 * the latter and produced scores 0.5 too low per gap on an otherwise IDENTICAL alignment
 * (KFI563: 2444.5 vs BioPython's 2445.0, one gap) — the cheapest possible way to find this out.
 */
export function alignSemiGlobalAffine(
  ref: string,
  query: string,
  sc: AffineScores = SEQALIGNER_SCORES,
): PairAlignment {
  return alignAffine(ref, query, sc, ALL_ENDS_FREE)
}

/**
 * Which end gaps cost nothing. `refStart`: leading reference bases may stay unaligned; `queryStart`:
 * leading query bases may hang before the reference; `refEnd` / `queryEnd` the same at the other end.
 * All four true is the semi-global alignment above; all four false is a global one, which is what
 * the anchor-chain aligner uses between two anchors (both ends pinned, nothing can be smeared).
 */
export interface EndGaps {
  refStart: boolean
  refEnd: boolean
  queryStart: boolean
  queryEnd: boolean
  /** The alignment may BEGIN at any cell: leading bases of both sequences are free (a soft clip). */
  localStart?: boolean
  /** The alignment may END at any cell: trailing bases of both sequences are free (a soft clip). */
  localEnd?: boolean
}
export const ALL_ENDS_FREE: EndGaps = { refStart: true, refEnd: true, queryStart: true, queryEnd: true }
export const NO_ENDS_FREE: EndGaps = { refStart: false, refEnd: false, queryStart: false, queryEnd: false }

/** Gotoh with a free / charged choice for each of the four end gaps (see EndGaps). */
export function alignAffine(
  ref: string,
  query: string,
  sc: AffineScores,
  ends: EndGaps,
): PairAlignment {
  const n = ref.length
  const m = query.length
  const { gapOpen: go, gapExtend: ge } = sc
  /** Cost of a charged end gap of length L (BioPython's convention, see above). */
  const endGap = (L: number) => (L <= 0 ? 0 : go + (L - 1) * ge)

  // Score rows (rolling) + full traceback planes (one byte per cell per state).
  const mPrev = new Float64Array(m + 1)
  const mCur = new Float64Array(m + 1)
  const xPrev = new Float64Array(m + 1)
  const xCur = new Float64Array(m + 1)
  const yPrev = new Float64Array(m + 1)
  const yCur = new Float64Array(m + 1)

  const width = m + 1
  const tbM = new Uint8Array((n + 1) * width)
  const tbX = new Uint8Array((n + 1) * width)
  const tbY = new Uint8Array((n + 1) * width)

  // The free-end-gap maximum may sit anywhere on the last ROW or the last COLUMN. The rolling rows
  // above only survive one step, so the column is captured here as the sweep passes it. This used to
  // be a second full DP pass over the whole matrix (`recomputeLastColumn`), which cost exactly as
  // much as the alignment itself and stated the recurrence a second time — two expressions of one
  // idea, which is the shape a drift bug takes.
  const colM = new Float64Array(n + 1)
  const colY = new Float64Array(n + 1)

  // Row 0: free leading gaps in the query (ref consumed for nothing) -> IX at score 0.
  mPrev[0] = 0
  xPrev[0] = NEG
  yPrev[0] = NEG
  for (let j = 1; j <= m; j++) {
    mPrev[j] = NEG
    xPrev[j] = NEG
    yPrev[j] = ends.queryStart ? 0 : endGap(j) // leading gap in the reference
    tbY[j] = IY
  }
  colM[0] = mPrev[m]
  colY[0] = yPrev[m]
  // A local end may be anywhere, including before anything is aligned (score 0 at the origin).
  let localBest = ends.localEnd ? 0 : NEG
  let localI = 0
  let localJ = 0

  for (let i = 1; i <= n; i++) {
    const ri = ref.charCodeAt(i - 1)
    const rowOff = i * width

    mCur[0] = NEG
    yCur[0] = NEG
    xCur[0] = ends.refStart ? 0 : endGap(i) // leading gap in the query
    tbX[rowOff] = IX

    for (let j = 1; j <= m; j++) {
      const sub = ri === query.charCodeAt(j - 1) ? sc.match : sc.mismatch

      // M: came diagonally from any state.
      const dM = mPrev[j - 1]
      const dX = xPrev[j - 1]
      const dY = yPrev[j - 1]
      let best = dM
      let from = M
      if (dX > best) {
        best = dX
        from = IX
      }
      if (dY > best) {
        best = dY
        from = IY
      }
      if (ends.localStart && 0 > best) {
        best = 0
        from = START
      }
      mCur[j] = best + sub
      tbM[rowOff + j] = from
      if (ends.localEnd && mCur[j] > localBest) {
        localBest = mCur[j]
        localI = i
        localJ = j
      }

      // IX: gap in the query, i.e. ref[i] against '-'. Vertical move.
      const openX = mPrev[j] + go
      const extX = xPrev[j] + ge
      if (openX >= extX) {
        xCur[j] = openX
        tbX[rowOff + j] = M
      } else {
        xCur[j] = extX
        tbX[rowOff + j] = IX
      }

      // IY: gap in the reference, i.e. query[j] against '-'. Horizontal move.
      const openY = mCur[j - 1] + go
      const extY = yCur[j - 1] + ge
      if (openY >= extY) {
        yCur[j] = openY
        tbY[rowOff + j] = M
      } else {
        yCur[j] = extY
        tbY[rowOff + j] = IY
      }
    }

    colM[i] = mCur[m]
    colY[i] = yCur[m]

    mPrev.set(mCur)
    xPrev.set(xCur)
    yPrev.set(yCur)
  }

  // End gaps are free: the alignment may finish anywhere on the last row or the last column,
  // then run out to the corner through free gaps.
  let bestScore = NEG
  let bi = n
  let bj = m
  let bs = M
  const consider = (s: number, i: number, j: number, st: number) => {
    if (s > bestScore) {
      bestScore = s
      bi = i
      bj = j
      bs = st
    }
  }
  // Last row (i = n): trailing gap in the reference is free.
  if (ends.queryEnd) {
    for (let j = 0; j <= m; j++) {
      consider(mPrev[j], n, j, M)
      consider(xPrev[j], n, j, IX)
    }
  }
  // Last column (j = m): trailing gap in the query is free. Scanned AFTER the last row, because
  // `consider` keeps the first of equal candidates and that order is what the golden master pins.
  if (ends.refEnd) {
    for (let i = 0; i <= n; i++) {
      consider(colM[i], i, m, M)
      consider(colY[i], i, m, IY)
    }
  }
  // The corner itself, in every state: the only end when neither trailing gap is free. Scanned last,
  // so with free ends (where the corner is already among the candidates) nothing changes.
  consider(mPrev[m], n, m, M)
  consider(xPrev[m], n, m, IX)
  consider(yPrev[m], n, m, IY)
  if (ends.localEnd) consider(localBest, localI, localJ, M)
  // A local start may also align nothing at all: every base is a leading free gap.
  if (ends.localStart) consider(0, n, m, START)

  // Traceback.
  const refOut: string[] = []
  const qryOut: string[] = []

  // Free trailing gaps from (bi, bj) out to (n, m).
  for (let i = n; i > bi; i--) {
    refOut.push(ref[i - 1])
    qryOut.push('-')
  }
  for (let j = m; j > bj; j--) {
    refOut.push('-')
    qryOut.push(query[j - 1])
  }

  let i = bi
  let j = bj
  let state = bs
  while (i > 0 && j > 0) {
    const off = i * width + j
    if (state === START) break
    if (state === M) {
      refOut.push(ref[i - 1])
      qryOut.push(query[j - 1])
      state = tbM[off]
      i--
      j--
    } else if (state === IX) {
      refOut.push(ref[i - 1])
      qryOut.push('-')
      state = tbX[off]
      i--
    } else {
      refOut.push('-')
      qryOut.push(query[j - 1])
      state = tbY[off]
      j--
    }
  }
  const startCell = { i, j }
  // Free leading gaps.
  while (i > 0) {
    refOut.push(ref[i - 1])
    qryOut.push('-')
    i--
  }
  while (j > 0) {
    refOut.push('-')
    qryOut.push(query[j - 1])
    j--
  }

  return {
    score: bestScore,
    refAligned: refOut.reverse().join(''),
    queryAligned: qryOut.reverse().join(''),
    start: startCell,
    end: { i: bi, j: bj },
  }
}

/**
 * Reverse complement, IUPAC codes included (R<->Y, K<->M, B<->V, D<->H; S, W, N are their own
 * complement). A mixed-base call on the minus strand used to come back uncomplemented, i.e. an R
 * shown where the truth is Y (review 2026-11-03).
 */
const COMPLEMENT_OF: Record<string, string> = {
  A: 'T', T: 'A', U: 'A', G: 'C', C: 'G', N: 'N',
  R: 'Y', Y: 'R', K: 'M', M: 'K', S: 'S', W: 'W', B: 'V', V: 'B', D: 'H', H: 'D',
  a: 't', t: 'a', u: 'a', g: 'c', c: 'g', n: 'n',
  r: 'y', y: 'r', k: 'm', m: 'k', s: 's', w: 'w', b: 'v', v: 'b', d: 'h', h: 'd',
}
export function reverseComplement(seq: string): string {
  let out = ''
  for (let i = seq.length - 1; i >= 0; i--) out += COMPLEMENT_OF[seq[i]] ?? seq[i]
  return out
}
