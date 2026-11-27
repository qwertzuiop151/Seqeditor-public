// Align a set of Sanger reads against one reference — the whole pipeline, in one pure function.
//
// This is the TypeScript port of SeqAligner's `/align` endpoint (backend/main.py). It is a
// transcription on purpose: the lab has been reading its output for months, and a "better" answer
// here is an answer that disagrees with previous ones without saying so. What it does NOT port is
// the Python: the aligner underneath is ours (src/align/semiGlobalAffine.ts) and reproduces
// BioPython's output character for character on 218 measured cases — see
// docs/plans/SeqEditor_SeqAligner-Integration_Plan.md §2.1.
//
// Pinned against a golden master generated from that backend: alignReads.goldenMaster.test.ts.

import { alignSemiGlobalAffine, reverseComplement, SEQALIGNER_SCORES, type AffineScores } from './semiGlobalAffine'
import { readAgreement, type ReadAgreement } from './constructAgreement'
import { filterWeakInsertions, mergeToMsa } from './msa'
import { leftNormalizeGaps } from './leftNormalize'
import { isNoCall } from './noCall'
import { findMems, indexReference, type RefIndex } from './anchorChain'
import { alignReadAnchored, EVIDENCE_SCORES, FULL_MATRIX_MAX_CELLS, frameOfSpan, scoreAlignment, type AnchoredAlignment, type BaseMeta, type Placement, type StructuralSegment } from './anchoredAlign'
import {
  augmentedRowToConstruct, eventCouldChange, eventsCompete, haplotypeOf, haplotypePositionToConstruct, MIN_GAIN, profileOfSpan, sharedEvents, spanFromHaplotype,
  toAugmented, type IndelEvent, type Span,
} from './haplotypeRealign'

export interface AlignInput {
  /** A stable key for this read (the window/file it came from). */
  id: string
  name: string
  /** Already trimmed — see mottTrim. Plus strand as read off the machine. */
  sequence: string
}

export interface ReadAlignment {
  id: string
  name: string
  /** The read on the MSA column axis, after weak-insertion pruning. */
  alignedSeq: string
  /**
   * For the k-th displayed (non-gap) base, the index of the base it came from IN THE READ AS
   * GIVEN — i.e. always the FORWARD order, even when `isReversed`.
   *
   * THIS IS THE ONE THING TO GET RIGHT WHEN DRAWING TRACES. A consumer must index the read's own
   * (forward) chromatogram with it and complement the channels; mirroring the trace as well
   * mirrors twice, and the result looks entirely plausible while ~900 bases of a 1200 bp read sit
   * under the wrong peak. Measured, not imagined — it happened while building the view.
   */
  baseIndices: number[]
  /**
   * A read cut at the origin is drawn as TWO pieces at the two ends of the axis, and this is how
   * many of its displayed bases sit before the seam. Undefined for every read that does not cross.
   *
   * A consumer needs it, because the columns between the two pieces are NOT a deletion — they are
   * the part of the construct this read never reached. Drawn as gaps they would paint the whole
   * plasmid as one enormous deletion. Counted in DISPLAYED BASES rather than columns on purpose:
   * that survives any later column filtering (pruned insertions, per-cluster views).
   */
  originSplitAfterBase?: number
  score: number
  /** Fraction over the COVERED region; N positions count in the denominator, never as matches. */
  identity: number
  gaps: number
  mismatches: number
  isReversed: boolean
  /**
   * WHERE the read agrees and where it does not (issue #108.1). A LABEL, never a filter: SeqMan Pro
   * drops a read that fails its join criteria, and this module does the opposite: every read
   * is shown and the user decides. Measured, SeqMan's own rule would have discarded four of
   * eight real test reads. Null only for a read covering nothing. See readAgreement.ts.
   */
  agreement: ReadAgreement | null
  /**
   * Stretches of the read that do not continue its placement (anchor-chain core, 2026-11-03): an
   * INVERTED stretch is drawn in its own construct columns as the reverse complement of what was
   * read; a stretch matching ELSEWHERE is drawn as an insertion. `fromBase`/`toBase` are displayed-base
   * indices [from, to), like `originSplitAfterBase`. Absent when there are none.
   */
  segments?: Array<StructuralSegment & { fromBase: number; toBase: number }>
  /** Other places the whole read fits as well (a duplicated element). Absent when there are none. */
  alternatives?: Placement[]
}

export interface AlignResult {
  referenceAligned: string
  reads: ReadAlignment[]
  /**
   * How many alignment columns hold a base the reads carry and the construct does not — INSERTIONS
   * relative to the reference. They can sit anywhere; `insertionsAfter` says where.
   *
   * It exists so the window can SAY it. Two very different findings produce it: a whole-plasmid
   * assembly longer than the map adds a run of columns at the END (which, because both start at the
   * same base, reads as "the plasmid starts over again"), while ordinary Sanger reads add a few
   * columns in the MIDDLE, where the sequencing genuinely disagrees with the file. Reporting the
   * first wording for the second case was issue #103 — the count was right, the sentence was not.
   */
  insertionColumns: number
  /**
   * Reference positions (1-based) AFTER which an insertion column sits, one entry per column.
   * A value equal to the reference length means the insertion is past the last base — the
   * whole-plasmid case; anything smaller is an insertion inside the construct.
   */
  insertionsAfter: number[]
}

export interface AlignOptions {
  scores?: AffineScores
  /** Insertion columns need at least this share of the reads covering them. */
  minSupport?: number
  /** Called between reads (0..1) — the work is seconds, so a caller may want to show progress. */
  onProgress?: (done: number, total: number) => void
  /**
   * The reference is a circle, so a read may cross its origin. Default TRUE — plasmids are the
   * whole point of this app, and treating a circle as a line is not a smaller truth, it is a wrong
   * one (measured: a whole-plasmid assembly of pDC011 reported 72.9 % identity and hung 2948 bases
   * off the end, when the two molecules are in fact IDENTICAL and merely cut at different points).
   */
  circularReference?: boolean
}

/**
 * Statistics over the COVERED region of a pairwise alignment: from the read's first aligned base to
 * its last, end gaps excluded. Ported from main.py:690-704 exactly — including that `N` is left out
 * of both match and mismatch counts while still counting toward the length, and that `gaps` counts
 * gap characters on BOTH strands.
 */
function pairwiseStats(refAligned: string, queryAligned: string) {
  let s = 0
  while (s < queryAligned.length && queryAligned[s] === '-') s++
  let e = queryAligned.length
  while (e > s && queryAligned[e - 1] === '-') e--

  let matches = 0
  let mismatches = 0
  let gaps = 0
  const coveredLen = e - s
  for (let k = s; k < e; k++) {
    const r = refAligned[k]
    const q = queryAligned[k]
    if (r === '-') gaps++
    if (q === '-') gaps++
    if (r === '-' || isNoCall(r) || q === '-' || isNoCall(q)) continue
    if (r === q) matches++
    else mismatches++
  }
  const identity = coveredLen > 0 ? Math.round((matches / coveredLen) * 10000) / 10000 : 0
  return { identity, gaps, mismatches }
}

export function alignReads(rawReference: string, rawReads: AlignInput[], opts: AlignOptions = {}): AlignResult {
  // CASE IS NORMALISED HERE, AND IT IS NOT COSMETIC. The matcher compares character codes, so a
  // lowercase reference against uppercase reads scores every position as a mismatch: the first live
  // run of this tool produced a 5771-column MSA for a 4476 bp construct, because OVE hands
  // `sequenceData.sequence` back in the case the FILE used. U is read as T for the same reason.
  const reference = rawReference.toUpperCase()
  const reads = rawReads.map((r) => ({ ...r, sequence: r.sequence.toUpperCase().replace(/U/g, 'T') }))

  const scores = opts.scores ?? SEQALIGNER_SCORES
  const circular = opts.circularReference !== false
  // ONE index of the construct for all reads (the oligo matcher's 10-mer index, align/anchorChain.ts).
  const longest = reads.reduce((mx, r) => Math.max(mx, r.sequence.length), 0)
  const index = indexReference(reference, circular, longest)

  const pairwise: [string, string][] = []
  const metas: BaseMeta[][] = []
  const per: Array<
    { score: number; identity: number; gaps: number; mismatches: number; isReversed: boolean } & Pick<
      AnchoredAlignment,
      'originSplitAfterBase' | 'segments' | 'alternatives'
    >
  > = []

  // THE ANCHOR-CHAIN CORE (2026-11-03). One matrix over the whole construct reported large indels
  // and inverted fragments as smears of invented point mutations (review §7); the read is now placed
  // by exact anchors and aligned base by base only between them. A read with no usable anchor at
  // all (a few bases, a failed run) still gets the full-matrix alignment.
  // Progress is reported HERE, as each read's alignment finishes: this step is where the time goes.
  // It used to be reported from the loop below, which only copies finished results, so the window
  // showed "aligning 0/N" for the whole run and all N steps arrived in one burst at the end
  // (whole-app review 22.11.2026).
  const first = reads.map((read, i) => {
    const a = alignReadAnchored(index, read.sequence, scores) ?? fullMatrixAlignment(reference, read.sequence, scores, index)
    opts.onProgress?.(i + 1, reads.length)
    return a
  })
  const { alignments, backbones } = realignAroundSharedEvents(reference, reads, first, scores, circular, longest)

  reads.forEach((_read, i) => {
    const a = alignments[i]
    pairwise.push(a.framePair)
    metas.push(a.meta)
    per.push({
      score: a.score,
      isReversed: a.isReversed,
      ...pairwiseStats(a.statPair[0], a.statPair[1]),
      originSplitAfterBase: a.originSplitAfterBase,
      segments: a.segments,
      alternatives: a.alternatives,
    })
  })

  // Insertion columns the reads share are columns of their own, and each read's inserted bases there are
  // ALIGNED to them (haplotypeRealign.ts, step 3); elsewhere the star merge as before.
  let merged: { mergedRef: string; mergedQueries: string[] }
  if (backbones.size) {
    const aug = toAugmented(reference, pairwise, backbones, scores)
    const m = mergeToMsa(aug.augmented, aug.pairs)
    merged = { mergedRef: augmentedRowToConstruct(m.mergedRef, aug.virtual), mergedQueries: m.mergedQueries }
  } else merged = mergeToMsa(reference, pairwise)
  const filtered = filterWeakInsertions(merged.mergedRef, merged.mergedQueries, opts.minSupport ?? 0.5)

  // Per read: which base of the ORIGINAL read each surviving displayed base came from. Walks the
  // PRE-filter merged row (its bases are in the same order as the pairwise row's, which is the order
  // of `meta`), so a pruned column simply does not emit an index.
  const readsOut: ReadAlignment[] = reads.map((read, qi) => {
    const preQ = merged.mergedQueries[qi]
    const meta = metas[qi]
    const p = per[qi]
    const idxs: number[] = []
    // The displayed bases of each structural segment, as RUNS of neighbouring bases. A segment is one
    // run, except on a circular construct where the origin cuts it: the frame then shows its tail
    // piece at the start of the row and its head piece at the end. One range from its first to its
    // last displayed base marked the whole read as inverted and reported construct positions 1 to n
    // (whole-app review 22.11.2026); each piece is now a range of its own.
    const segRuns = new Map<number, [number, number][]>()
    let eff = 0
    for (let col = 0; col < preQ.length; col++) {
      if (preQ[col] === '-') continue
      if (filtered.keep[col]) {
        const mt = meta[eff]
        if (mt.seg >= 0) {
          const runs = segRuns.get(mt.seg) ?? []
          const last = runs[runs.length - 1]
          if (last && last[1] === idxs.length) last[1] = idxs.length + 1
          else runs.push([idxs.length, idxs.length + 1])
          segRuns.set(mt.seg, runs)
        }
        idxs.push(mt.given)
      }
      eff++
    }
    // The construct positions a stretch REPORTS are those of the columns it is DRAWN in. The chain's
    // own extent can be a few bases wider: at an inversion's ends the same bases may fit both
    // orientations, the drawing gives them to the forward side, and the tooltip said 1,538 over a band
    // starting at 1,543 (2.16.45, KFI558). Text and picture must say the same.
    const drawnRef = (fromBase: number, toBase: number): [number, number] | null => {
      const row = filtered.queries[qi]
      let k = 0, pos = 0, first = 0, last = 0
      for (let c = 0; c < row.length; c++) {
        if (filtered.ref[c] !== '-') pos++
        if (row[c] === '-') continue
        if (k === fromBase) first = Math.max(1, filtered.ref[c] === '-' ? pos + 1 : pos)
        if (k === toBase - 1) { last = Math.max(1, pos); break }
        k++
      }
      return first && last ? [first, last] : null
    }
    const segments = p.segments
      .flatMap((sg, k) => (segRuns.get(k) ?? []).map((r) => ({ sg, r })))
      .map(({ sg, r }) => {
        const at = sg.kind === 'inverted' ? drawnRef(r[0], r[1]) : null
        return { ...sg, ...(at ? { refFrom: at[0], refTo: at[1] } : {}), fromBase: r[0], toBase: r[1] }
      })
    return {
      id: read.id,
      name: read.name,
      alignedSeq: filtered.queries[qi],
      baseIndices: idxs,
      originSplitAfterBase: p.originSplitAfterBase,
      score: p.score,
      identity: p.identity,
      gaps: p.gaps,
      mismatches: p.mismatches,
      isReversed: p.isReversed,
      // Read off the FILTERED rows, i.e. the alignment as it will be drawn, so a column the view
      // does not show cannot count against the read in the sentence beside it.
      agreement: readAgreement(filtered.ref, filtered.queries[qi]),
      ...(segments.length ? { segments } : {}),
      ...(p.alternatives.length ? { alternatives: p.alternatives } : {}),
    }
  })

  // WHERE the reads carry bases the construct does not: every gap column in the aligned reference,
  // named by the reference position it follows (issue #103).
  const insertionsAfter: number[] = []
  let refPos = 0
  for (const ch of filtered.ref) {
    if (ch === '-') insertionsAfter.push(refPos)
    else refPos++
  }

  return {
    referenceAligned: filtered.ref,
    reads: readsOut,
    insertionColumns: insertionsAfter.length,
    insertionsAfter,
  }
}

/**
 * Steps 1 and 2 of haplotypeRealign.ts: the indels at least two reads carry identically, and every
 * other read near one of them aligned again against the construct with that indel applied, taking that
 * alignment when it explains the read clearly better. Everything is done on each read's CONTIGUOUS
 * span (`statPair` from `spanStart`), so a read crossing the origin or carrying an inverted / elsewhere
 * stretch is realigned like any other; the result is put back on the construct's axis with the same
 * `frameOfSpan` the aligner uses. Returns the backbone insertions (position -> bases) for step 3.
 */
function realignAroundSharedEvents(
  reference: string,
  reads: AlignInput[],
  first: AnchoredAlignment[],
  scores: AffineScores,
  circular: boolean,
  longest: number,
): { alignments: AnchoredAlignment[]; backbones: Map<number, string> } {
  const n = reference.length
  const spanOf = (a: AnchoredAlignment): Span => ({ ref: a.statPair[0], q: a.statPair[1], start: a.spanStart })
  const events = sharedEvents(first.map(spanOf), n, circular)
  const alignments = first.slice()
  if (!events.length) return { alignments, backbones: new Map() }
  // What each read's own alignment looks like near an event, made once per read, and its score.
  const profiles = first.map((a) => profileOfSpan(spanOf(a)))
  const baseScore: (number | undefined)[] = []
  const best: ({ gain: number; al: AnchoredAlignment } | null)[] = first.map(() => null)
  // The shared events each read carries itself: it is not moved onto a competing event on the same
  // stretch (haplotypeRealign.eventsCompete).
  const carried: IndelEvent[][] = first.map(() => [])
  for (const e of events) for (const i of e.carriers) carried[i]?.push(e)
  // EVENT BY EVENT, so one haplotype index exists at a time (each is an offset table plus positions
  // for the whole construct; one per event kept until the end was gigabytes for a few hundred
  // events). Per read the events are still visited in the same order, so a tie between two events
  // goes to the same one as before.
  for (const e of events) {
    let ix: ReturnType<typeof indexReference> | null = null
    for (let i = 0; i < first.length; i++) {
      const profile = profiles[i]
      // Only a read whose own alignment differs from the construct near the event, or begins or ends
      // there, can gain from the haplotype (haplotypeRealign.eventCouldChange). The rest, which is
      // nearly every pair in a set of long reads, is not aligned again.
      if (e.carriers.includes(i) || !profile || !eventCouldChange(profile, e, n, circular)) continue
      if (carried[i].some((own) => eventsCompete(own, e, n, circular))) continue
      ix ??= indexReference(haplotypeOf(reference, e), circular, longest)
      const h = alignReadAnchored(ix, reads[i].sequence, scores)
      if (!h) continue
      const base = (baseScore[i] ??= scoreAlignment(first[i].statPair[0], first[i].statPair[1], EVIDENCE_SCORES))
      const gain = scoreAlignment(h.statPair[0], h.statPair[1], EVIDENCE_SCORES) - base
      const had = best[i]
      if (gain < MIN_GAIN || (had && gain <= had.gain)) continue
      const sp = spanFromHaplotype({ ref: h.statPair[0], q: h.statPair[1], start: h.spanStart }, e, reference, circular)
      const [sr, sq] = leftNormalizeGaps(sp.ref, sp.q)
      const fr = frameOfSpan(sr, sq, sp.start, reference, circular, h.spanMeta)
      const toC = (p: number) => haplotypePositionToConstruct(p, e, n)
      best[i] = {
        gain,
        al: {
          ...h,
          framePair: fr.framePair,
          meta: fr.frameMeta,
          originSplitAfterBase: fr.originSplitAfterBase,
          statPair: [sr, sq],
          spanStart: sp.start,
          score: scoreAlignment(sr, sq, scores),
          segments: h.segments.map((sg) => ({ ...sg, refFrom: toC(sg.refFrom), refTo: toC(sg.refTo) })),
          alternatives: h.alternatives.map((pl) => ({ ...pl, refFrom: toC(pl.refFrom), refTo: toC(pl.refTo) })),
        },
      }
    }
  }
  best.forEach((b, i) => {
    if (b) alignments[i] = b.al
  })
  const backbones = new Map<number, string>()
  for (const e of events) if (e.ins && !backbones.has(e.g)) backbones.set(e.g, e.ins)
  return { alignments, backbones }
}

/**
 * The read against the whole construct in one matrix, both strands, end gaps free: the aligner before
 * the anchor-chain core, kept for a read with no usable anchor (a few bases, a failed run). A tie
 * goes to forward, the original `score_rev > score_fwd`.
 */
function fullMatrixAlignment(reference: string, read: string, scores: AffineScores, index: RefIndex): AnchoredAlignment {
  const m = read.length
  // One matrix over the WHOLE construct is (n + 1) x (m + 1) cells, three bytes each, per strand: a
  // failed 1 kb Sanger read against a 364 kb genome asked for 1.1 GB per strand and took 16 s
  // (whole-app review 22.11.2026). Where that matrix is larger than the bound, the read is aligned
  // against the WINDOW of the construct where its short exact matches gather instead.
  if ((reference.length + 1) * (m + 1) > FULL_MATRIX_MAX_CELLS) return windowAlignment(reference, read, scores, index)
  const fwd = alignSemiGlobalAffine(reference, read, scores)
  const rev = alignSemiGlobalAffine(reference, reverseComplement(read), scores)
  const isReversed = rev.score > fwd.score
  const chosen = isReversed ? rev : fwd
  const pair = leftNormalizeGaps(chosen.refAligned, chosen.queryAligned)
  const meta: BaseMeta[] = Array.from({ length: m }, (_, k) => ({ given: isReversed ? m - 1 - k : k, flip: isReversed, seg: -1 }))
  return { isReversed, framePair: pair, statPair: pair, spanStart: 0, spanMeta: meta, meta, score: chosen.score, segments: [], alternatives: [] }
}

/**
 * `fullMatrixAlignment` for a construct too long for one matrix: the read (either strand) against a
 * window of the construct, chosen by where its exact seed matches lie most densely (the anchor index's
 * seeds; a read comes here because none of them forms a usable chain, not because it has none). The
 * window is three read lengths wide, or as wide as the cell bound allows; a read with no seed match
 * at all is aligned at the start of the construct and reads as what it is, a read that does not fit.
 * The result is laid out against the whole construct, like the full matrix's.
 */
function windowAlignment(reference: string, read: string, scores: AffineScores, index: RefIndex): AnchoredAlignment {
  const n = reference.length
  const m = read.length
  const binWidth = Math.max(64, m >> 1)
  let best = { weight: 0, reversed: false, diagonal: 0 }
  for (const reversed of [false, true]) {
    const votes = new Map<number, number>()
    for (const mem of findMems(index, reversed ? reverseComplement(read) : read, 1)) {
      const bin = Math.floor(((((mem.r - mem.q) % n) + n) % n) / binWidth)
      const weight = (votes.get(bin) ?? 0) + mem.len
      votes.set(bin, weight)
      if (weight > best.weight) best = { weight, reversed, diagonal: bin * binWidth + (binWidth >> 1) }
    }
  }
  const width = Math.max(1, Math.min(3 * m, Math.floor(FULL_MATRIX_MAX_CELLS / (m + 1)) - 1, n))
  const lo = Math.max(0, Math.min(n - width, best.diagonal - Math.floor((width - m) / 2)))
  const hi = lo + width
  const oriented = best.reversed ? reverseComplement(read) : read
  const local = alignSemiGlobalAffine(reference.slice(lo, hi), oriented, scores)
  const pair = leftNormalizeGaps(
    reference.slice(0, lo) + local.refAligned + reference.slice(hi),
    '-'.repeat(lo) + local.queryAligned + '-'.repeat(n - hi),
  )
  const meta: BaseMeta[] = Array.from({ length: m }, (_, k) => ({ given: best.reversed ? m - 1 - k : k, flip: best.reversed, seg: -1 }))
  return { isReversed: best.reversed, framePair: pair, statPair: pair, spanStart: 0, spanMeta: meta, meta, score: local.score, segments: [], alternatives: [] }
}
