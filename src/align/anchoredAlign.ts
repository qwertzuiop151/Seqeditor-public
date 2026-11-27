// One read against the construct, built from anchor chains (align/anchorChain.ts).
//
// The read is cut into BLOCKS, in read order: the best chain (the primary placement), and, where the
// primary chain leaves a hole of 30+ read bases, a second chain found in that hole:
//   * on the OTHER strand, lying where the hole is in the construct -> an INVERTED stretch, aligned
//     as its reverse complement in its own construct columns (four real KFI clones carry one);
//   * anywhere else (other strand elsewhere, or the same strand at another place) -> bases that
//     match the construct ELSEWHERE, shown as an insertion at the hole and reported with their place.
// Inside a block the bases between two anchors are aligned GLOBALLY (both ends pinned, so a large
// deletion or insertion cannot be smeared into point mutations); at a block's free sides the
// alignment may stop anywhere (soft clip) and what is left over is shown as bases the construct does
// not have here. A whole read is laid onto the construct's own coordinates; a read crossing the
// origin of a circle comes out as two pieces with the unread middle between them.
import { ALL_ENDS_FREE, alignAffine, NO_ENDS_FREE, reverseComplement, type AffineScores, type EndGaps, type PairAlignment } from './semiGlobalAffine'
import { bestChain, findMems, MIN_CHAIN, type Chain, type Mem, type RefIndex } from './anchorChain'
import { leftNormalizeGaps } from './leftNormalize'

/** Per displayed read base: which base of the read AS GIVEN it is, whether it is shown as that base's
 *  complement, and which structural segment it belongs to (-1: none). */
export interface BaseMeta {
  given: number
  flip: boolean
  seg: number
}

/** A stretch of the read that does not continue the primary placement. Construct positions 1-based
 *  inclusive, read positions as given, 0-based inclusive. */
export interface StructuralSegment {
  kind: 'inverted' | 'elsewhere'
  refFrom: number
  refTo: number
  /** -1: the read stretch matches the construct's reverse strand there. */
  strand: 1 | -1
  readFrom: number
  readTo: number
}

/** Another place the whole read fits as well (a duplicated element, the plastid inverted repeat). */
export interface Placement {
  refFrom: number
  refTo: number
  strand: 1 | -1
}

export interface AnchoredAlignment {
  isReversed: boolean
  /** The read on the construct's own axis: whole construct, end gaps where the read is absent. */
  framePair: [string, string]
  /** The read's contiguous alignment (no unread middle), for its statistics. */
  statPair: [string, string]
  /** Construct position (0-based, within [0, n)) of the first construct base of `statPair`; on a circle
   *  the span may run on past n, i.e. across the origin. */
  spanStart: number
  /** Per read base of statPair[1], in column order (= `meta` unless the read is cut at the origin). */
  spanMeta: BaseMeta[]
  /** One entry per read base of framePair[1], in column order. */
  meta: BaseMeta[]
  score: number
  originSplitAfterBase?: number
  segments: StructuralSegment[]
  alternatives: Placement[]
}

/** Holes in the primary chain shorter than this are aligned through, never searched. */
const HOLE_MIN = 30
/** A second chain must anchor this much to make a stretch structural. */
const SEGMENT_MIN = 25
/** How far a segment's construct position may stray from the hole it fills and still be in place. */
const PLACE_TOL = 30
/** A second placement of the whole read this close to the first is reported as an alternative. */
const ALT_FRACTION = 0.95
/** A diagonal jump between two anchors this large is bridged (see emitBridge), not filled globally. */
const BIG_INDEL = 30
/** A read end is soft-clipped only when at least this many of its bases would be left unaligned. */
const CLIP_MIN = 30
/** Inside a bridge, read bases are left unaligned once 10 or more would score negative strictly. */
const BRIDGE_CLIP = 10
/** Scores for the EVIDENCE question only (does a stretch fit inverted / elsewhere far better than
 *  forward?): unrelated sequence scores negative here, so it cannot look half explained. */
export const EVIDENCE_SCORES: AffineScores = { match: 1, mismatch: -3, gapOpen: -5, gapExtend: -2 }

/**
 * The most cells the full-matrix second pass may fill (reference window x read). The pass keeps three
 * traceback planes of one byte per cell and its time grows with the same product. Measured 22.11.2026
 * (dev/whole-app-review/packet1/align-full-matrix-second-pass-cost-by-read-length.mjs): a 4 kb read is
 * 16.5 M cells, 47 MB and 0.2 s; 12 kb is 145 M cells, 416 MB and 1.6 s; a 364 kb contig against its own
 * construct asked for 132 GB per plane and the allocation error ended the whole run, with no read aligned.
 * Above this bound the read keeps its anchored alignment.
 */
export const FULL_MATRIX_MAX_CELLS = 150_000_000

/**
 * Whether the full-matrix second pass can improve on the anchored alignment at a cost that can be paid:
 * not when the anchored alignment already has the highest score a read of this length can reach (every
 * base matched: nothing can beat it), and not when the matrix is larger than FULL_MATRIX_MAX_CELLS.
 */
export function fullMatrixIsWorthIt(windowLength: number, readLength: number, anchoredScore: number, sc: AffineScores): boolean {
  if (anchoredScore >= readLength * sc.match - 1e-9) return false
  return (windowLength + 1) * (readLength + 1) <= FULL_MATRIX_MAX_CELLS
}

interface Block {
  /** aligned as the reverse complement of the oriented read */
  flip: boolean
  /** the string the anchors index: the oriented read, or its reverse complement */
  S: string
  mems: Mem[]
  /** the S bases this block owns */
  sFrom: number
  sTo: number
  seg: number
}
type Item = { kind: 'block'; block: Block } | { kind: 'insert'; from: number; to: number; seg: number }

/** Affine score of a pairwise alignment, end gaps free (the semi-global model). */
export function scoreAlignment(refAl: string, qAl: string, sc: AffineScores): number {
  let first = 0
  while (first < refAl.length && (refAl[first] === '-' || qAl[first] === '-')) first++
  let last = refAl.length - 1
  while (last >= 0 && (refAl[last] === '-' || qAl[last] === '-')) last--
  let total = 0
  let inR = false
  let inQ = false
  for (let c = first; c <= last; c++) {
    const r = refAl[c], q = qAl[c]
    if (r === '-' && q === '-') continue
    if (r === '-') { total += inR ? sc.gapExtend : sc.gapOpen; inR = true; inQ = false }
    else if (q === '-') { total += inQ ? sc.gapExtend : sc.gapOpen; inQ = true; inR = false }
    else { total += r === q ? sc.match : sc.mismatch; inR = false; inQ = false }
  }
  return total
}

/**
 * How many columns of an outer extension to keep, counted from the anchor side, under a STRICT
 * score (match +1, mismatch -2, gap -2 per column). Under the alignment scores unrelated bases earn
 * +0.61 per base, so the extension DP happily runs through junk; this cuts at the best strict
 * prefix. Only a cut that leaves 30 or more read bases unmatched is taken (`clipMin`): a few bad bases
 * at a read end stay aligned as before, a long unmatched stretch (junk, or DNA that is not from this
 * construct) is shown as bases the construct does not have there instead of as invented mutations.
 */
export function strictKeep(refAl: string, qAl: string, fromEnd: boolean, clipMin = CLIP_MIN): number {
  const L = refAl.length
  let run = 0, best = 0, bestCols = 0
  for (let k = 0; k < L; k++) {
    const c = fromEnd ? L - 1 - k : k
    const r = refAl[c], q = qAl[c]
    if (r === '-' && q === '-') continue
    // N is a base call that could not be made: no evidence for or against the construct, so it
    // neither extends nor cuts (a run of N at a junction used to end the alignment before it).
    run += r === '-' || q === '-' ? -2 : q === 'N' ? 0 : r === q ? 1 : -2
    if (run > best) { best = run; bestCols = k + 1 }
  }
  let clipped = 0
  for (let k = bestCols; k < L; k++) if (qAl[fromEnd ? L - 1 - k : k] !== '-') clipped++
  return clipped >= clipMin ? bestCols : L
}

/**
 * A contiguous span alignment (construct bases from `spanStart`, running on past the end on a circle)
 * placed on the construct's own axis: end gaps where the read is absent; a span crossing the origin is
 * cut there into two pieces at the two ends of the axis, and `originSplitAfterBase` says how many read
 * bases stand before the seam. `meta` is per read base in span order; the frame order is returned.
 */
export function frameOfSpan(
  spanRef: string,
  spanQ: string,
  spanStart: number,
  construct: string,
  circular: boolean,
  meta: BaseMeta[],
): { framePair: [string, string]; frameMeta: BaseMeta[]; originSplitAfterBase?: number } {
  const n = construct.length
  const R0 = spanStart
  let refCount = 0
  for (const ch of spanRef) if (ch !== '-') refCount++
  const R1 = R0 + refCount
  const uncovered = (a: number, b: number) => (b > a ? construct.slice(a, b) : '')
  if (!circular || R1 <= n) {
    const pre = uncovered(0, R0), post = uncovered(R1, n)
    return { framePair: [pre + spanRef + post, '-'.repeat(pre.length) + spanQ + '-'.repeat(post.length)], frameMeta: meta }
  }
  // Cut where the span passes the origin; insertion columns ON the seam stay before it.
  let seen = 0, cut = spanRef.length
  for (let c = 0; c < spanRef.length; c++) {
    if (spanRef[c] === '-') continue
    if (R0 + seen === n) { cut = c; break }
    seen++
  }
  const headRef = spanRef.slice(0, cut), headQ = spanQ.slice(0, cut)
  const tailRef = spanRef.slice(cut), tailQ = spanQ.slice(cut)
  const mid = uncovered(R1 - n, R0)
  const headBases = [...headQ].filter((ch) => ch !== '-').length
  const tailBases = meta.length - headBases
  return {
    framePair: [tailRef + mid + headRef, tailQ + '-'.repeat(mid.length) + headQ],
    frameMeta: [...meta.slice(headBases), ...meta.slice(0, headBases)],
    ...(headBases > 0 && tailBases > 0 ? { originSplitAfterBase: tailBases } : {}),
  }
}

/** The oriented-read interval [from, to) an anchor of the reverse-complement string stands for. */
const flipSpan = (x: Mem, m: number): [number, number] => [m - x.q - x.len, m - x.q]

export function alignReadAnchored(
  ref: RefIndex,
  read: string,
  sc: AffineScores,
): AnchoredAlignment | null {
  const { n, circular, seq } = ref
  const m = read.length
  const rc = reverseComplement(read)
  const memsF = findMems(ref, read)
  const memsR = findMems(ref, rc)
  const chainF = bestChain(memsF, ref)
  const chainR = bestChain(memsR, ref)
  const scoreF = chainF?.score ?? -Infinity
  const scoreR = chainR?.score ?? -Infinity
  if (Math.max(scoreF, scoreR) < MIN_CHAIN) return null
  // A tie goes to forward, as in the original orientation vote.
  const isReversed = scoreR > scoreF
  const oriented = isReversed ? rc : read
  const other = isReversed ? read : rc
  const primary = (isReversed ? chainR : chainF)!
  const memsO = isReversed ? memsR : memsF
  const memsX = isReversed ? memsF : memsR
  const otherChain = isReversed ? chainF : chainR

  const refAt = (p: number) => seq[circular ? ((p % n) + n) % n : p]
  const refSlice = (a: number, b: number) => {
    let s = ''
    for (let p = a; p < b; p++) s += refAt(p)
    return s
  }
  const givenOf = (o: number) => (isReversed ? m - 1 - o : o)

  // ── second chains in the holes of the primary one ─────────────────────────────────────────────
  const P = primary.mems
  const usedO = new Set(P.map((x) => `${x.q}:${x.r % n}`))
  const segments: StructuralSegment[] = []
  type Hole = { from: number; to: number; at: number } // `at`: index of the primary anchor after it
  const holes: Hole[] = []
  if (P[0].q >= HOLE_MIN) holes.push({ from: 0, to: P[0].q, at: 0 })
  for (let i = 0; i + 1 < P.length; i++) {
    const from = P[i].q + P[i].len
    if (P[i + 1].q - from >= HOLE_MIN) holes.push({ from, to: P[i + 1].q, at: i + 1 })
  }
  const lastP = P[P.length - 1]
  if (m - (lastP.q + lastP.len) >= HOLE_MIN) holes.push({ from: lastP.q + lastP.len, to: m, at: P.length })

  // What each hole becomes, by the index of the primary anchor that follows it.
  const fills = new Map<number, { item: Item; block?: Block }>()
  for (const h of holes) {
    const inHoleX = (x: Mem) => {
      const [a, b] = flipSpan(x, m)
      return a >= h.from - 10 && b <= h.to + 10
    }
    const inHoleO = (x: Mem) => x.q >= h.from - 10 && x.q + x.len <= h.to + 10 && !usedO.has(`${x.q}:${x.r % n}`)
    const cx = bestChain(memsX, ref, inHoleX)
    const co = bestChain(memsO, ref, inHoleO)
    const pick = (cx?.score ?? 0) >= (co?.score ?? 0) ? { c: cx, flip: true } : { c: co, flip: false }
    if (!pick.c || pick.c.score < SEGMENT_MIN) continue
    const c = pick.c
    // Where the hole lies in the construct: after the anchor before it, before the anchor after it.
    const before = h.at > 0 ? P[h.at - 1] : null
    const after = h.at < P.length ? P[h.at] : null
    const zoneLo = before ? before.r + before.len : after!.r - (h.to - h.from) - 3 * PLACE_TOL
    const zoneHi = after ? after.r : before!.r + before!.len + (h.to - h.from) + 3 * PLACE_TOL
    // Shift the chain by a whole turn if that brings it next to the hole.
    let shift = 0
    if (circular) {
      const mid = (zoneLo + zoneHi) / 2
      for (const s of [-n, n]) if (Math.abs(c.mems[0].r + s - mid) < Math.abs(c.mems[0].r + shift - mid)) shift = s
    }
    const cr0 = c.mems[0].r + shift
    const crLast = c.mems[c.mems.length - 1]
    const cr1 = crLast.r + crLast.len + shift
    const inZone = cr0 >= zoneLo - PLACE_TOL && cr1 <= zoneHi + PLACE_TOL
    // The same strand inside the hole's own stretch is no structural change: the global fill aligns it.
    if (!pick.flip && inZone) continue
    const inPlace = pick.flip && inZone
    // OVERWHELMING EVIDENCE ONLY (2026-11-03: never turn stretches round on the strength of random
    // mutations; what is shown must always be right). The stretch counts as inverted / matching
    // elsewhere only when that explains at least 80 % of its bases AND at least 30 points more than
    // the ordinary forward alignment at the same place. A palindrome (a terminator stem) aligns as
    // well forwards as backwards and is never turned; a stretch full of point mutations has no
    // second chain at all.
    const holeBits = oriented.slice(h.from, h.to)
    const explained = (pa: PairAlignment) => {
      let k = 0
      for (let col = 0; col < pa.refAligned.length; col++) if (pa.refAligned[col] !== '-' && pa.refAligned[col] === pa.queryAligned[col]) k++
      return k / holeBits.length
    }
    const win = (a: number, b: number) => (circular ? refSlice(a, b) : refSlice(Math.max(0, a), Math.min(n, b)))
    const zoneRef = win(Math.floor(zoneLo) - PLACE_TOL, Math.ceil(zoneHi) + PLACE_TOL)
    // Judged under STRICT scores: under the alignment scores (+2/-1/-2/-0.5) gaps are so cheap that a
    // stretch "explains" two thirds of its bases against sequence it has nothing to do with (measured on
    // KFI560: 0.68 forward for its inverted fragment), which would hide a real inversion.
    const forward = explained(alignAffine(zoneRef, holeBits, EVIDENCE_SCORES, ALL_ENDS_FREE))
    const candRef = inPlace ? zoneRef : win(cr0 - PLACE_TOL, cr1 + PLACE_TOL)
    const candidate = explained(alignAffine(candRef, pick.flip ? reverseComplement(holeBits) : holeBits, EVIDENCE_SCORES, ALL_ENDS_FREE))
    if (candidate < 0.8 || candidate - forward < 0.3) continue
    const segId = segments.length
    // read extent in oriented coordinates
    const spans = c.mems.map((x) => (pick.flip ? flipSpan(x, m) : ([x.q, x.q + x.len] as [number, number])))
    const oFrom = Math.max(h.from, Math.min(...spans.map((s) => s[0])))
    const oTo = Math.min(h.to, Math.max(...spans.map((s) => s[1])))
    const g0 = givenOf(oFrom), g1 = givenOf(oTo - 1)
    const refFrom1 = ((((cr0 % n) + n) % n) + 1)
    const refTo1 = ((((cr1 - 1) % n) + n) % n) + 1
    segments.push({
      kind: inPlace ? 'inverted' : 'elsewhere',
      refFrom: refFrom1,
      refTo: refTo1,
      strand: pick.flip ? -1 : 1,
      readFrom: Math.min(g0, g1),
      readTo: Math.max(g0, g1),
    })
    if (inPlace) {
      // Clip the block to the hole, in the construct (never over a primary anchor) and in the read.
      const lo = before ? before.r + before.len : -Infinity
      const hi = after ? after.r : Infinity
      const sLo = m - oTo, sHi = m - oFrom // the hole in reverse-complement coordinates
      const mems: Mem[] = []
      for (const x of c.mems) {
        let q = x.q, r = x.r + shift, len = x.len
        const cut0 = Math.max(0, lo - r, sLo - q)
        q += cut0; r += cut0; len -= cut0
        const cut1 = Math.max(0, r + len - hi, q + len - sHi)
        len -= cut1
        if (len > 0) mems.push({ q, r, len })
      }
      if (mems.length) {
        // THE STRETCH RUNS ON OVER A MISCALLED BASE (issue #202). The chain ends where the last exact
        // anchor of 14+ bases ends; a substitution near an end of the stretch leaves the inverted bases
        // beyond it outside the chain. They belong to the stretch, so the chain is carried on along its
        // own diagonal, inside the hole and between the primary anchors, for as long as the bases keep
        // matching under a strict score (match +1, mismatch -2; taken only when it gains 4 or more, i.e.
        // not for a chance match of a few bases). Bases that do not match this way are not inverted
        // bases: they go to the neighbouring items as forward bases (see the ownership rule below).
        const sHoleLo = m - h.to, sHoleHi = m - h.from
        const grow = (dir: 1 | -1) => {
          const edge = dir > 0 ? mems[mems.length - 1] : mems[0]
          const q0 = dir > 0 ? edge.q + edge.len : edge.q - 1
          const r0 = dir > 0 ? edge.r + edge.len : edge.r - 1
          const inside = (t: number) => {
            const q = q0 + dir * t, r = r0 + dir * t
            return q >= sHoleLo && q < sHoleHi && r >= lo && r < hi && (circular || (r >= 0 && r < n))
          }
          let run = 0, best = 0, bestLen = 0
          for (let t = 0; inside(t); t++) {
            run += other[q0 + dir * t] === refAt(r0 + dir * t) ? 1 : -2
            if (run > best) { best = run; bestLen = t + 1 }
            if (run < best - 8) break
          }
          if (best < 4) return
          // the matching runs of the accepted extension, as anchors of their own
          const add: Mem[] = []
          let start = -1
          for (let t = 0; t <= bestLen; t++) {
            const hit = t < bestLen && other[q0 + dir * t] === refAt(r0 + dir * t)
            if (hit && start < 0) start = t
            if (!hit && start >= 0) {
              const len = t - start
              add.push(dir > 0 ? { q: q0 + start, r: r0 + start, len } : { q: q0 - (t - 1), r: r0 - (t - 1), len })
              start = -1
            }
          }
          if (dir > 0) mems.push(...add)
          else mems.unshift(...add.reverse())
        }
        grow(1)
        grow(-1)
        fills.set(h.at, { item: { kind: 'block', block: { flip: true, S: other, mems, sFrom: sLo, sTo: sHi, seg: segId } } })
        continue
      }
      segments[segId].kind = 'elsewhere'
    }
    fills.set(h.at, { item: { kind: 'insert', from: oFrom, to: oTo, seg: segId } })
  }

  // ── items in read order (= construct order for everything that is in place) ──────────────────
  const items: Item[] = []
  let cur: Mem[] = []
  const flushPrimary = () => {
    if (cur.length) items.push({ kind: 'block', block: { flip: false, S: oriented, mems: cur, sFrom: 0, sTo: 0, seg: -1 } })
    cur = []
  }
  for (let i = 0; i <= P.length; i++) {
    const f = fills.get(i)
    if (f) {
      flushPrimary()
      items.push(f.item)
    }
    if (i < P.length) cur.push(P[i])
  }
  flushPrimary()
  // Owned read bases: each item from its own anchored start (the first from 0) to the next item's.
  //
  // AN INVERTED BLOCK OWNS ITS CHAIN'S BASES AND NO OTHERS (issue #202, 13.11.2026). It used to own every
  // read base up to the next item (and, as the first item, from base 0). Those extra bases are not part
  // of the inverted stretch, but they were aligned and emitted through the block, i.e. as the reverse
  // complement, on the far side of the stretch, and outside the rewrite below that turns the stretch
  // back into the read's own letters: KFI560 begins CACGCCC, and those seven bases were drawn as GGGCGTG
  // behind its inverted fragment (19 of 559 simulated error-free reads with an inversion, 54 of 395 with
  // 1 % substitutions). Now the bases of the hole before the chain belong to the item before it and the
  // bases after the chain to the item after it, both forward; at a read end they are the read's own
  // lead-in / tail (see flipLead and flipTail below).
  const flipSpanOf = (b: Block): [number, number] => {
    const last = b.mems[b.mems.length - 1]
    return [m - (last.q + last.len), m - b.mems[0].q] // [oFrom, oTo) in oriented coordinates
  }
  const orientedStart = (it: Item): number => {
    if (it.kind === 'insert') return it.from
    const b = it.block
    return b.flip ? flipSpanOf(b)[0] : b.mems[0].q
  }
  const starts = items.map(orientedStart)
  const firstItem = items[0]
  if (!(firstItem.kind === 'block' && firstItem.block.flip)) starts[0] = 0
  items.forEach((_it, k) => {
    // the item after an inverted block begins where that block's chain ends
    const prev = k > 0 ? items[k - 1] : null
    if (prev && prev.kind === 'block' && prev.block.flip) starts[k] = flipSpanOf(prev.block)[1]
  })
  items.forEach((it, k) => {
    const from = starts[k]
    const to = k + 1 < items.length ? starts[k + 1] : m
    if (it.kind === 'insert') { it.from = from; it.to = to; return }
    const b = it.block
    if (b.flip) { b.sFrom = b.mems[0].q; const last = b.mems[b.mems.length - 1]; b.sTo = last.q + last.len } else { b.sFrom = from; b.sTo = to }
  })

  // ── assembly along the construct ────────────────────────────────────────────────────────────────
  const refCols: string[] = []
  const qCols: string[] = []
  const meta: BaseMeta[] = []
  let refCount = 0 // construct bases emitted into the span
  const metaOf = (b: Block | null, sIdx: number, seg: number): BaseMeta => {
    const o = b && b.flip ? m - 1 - sIdx : sIdx
    return { given: givenOf(o), flip: isReversed !== !!(b && b.flip), seg }
  }
  const emitRef = (ch: string) => { refCols.push(ch); qCols.push('-'); refCount++ }
  const emitQuery = (ch: string, mt: BaseMeta) => { refCols.push('-'); qCols.push(ch); meta.push(mt) }
  const emitPair = (r: string, q: string, mt: BaseMeta) => { refCols.push(r); qCols.push(q); meta.push(mt); refCount++ }
  /** Emit a DP result's columns; query bases are numbered from `s0` in block `b`. */
  const emitAligned = (pa: PairAlignment, b: Block | null, s0: number, seg: number, fromCol = 0, toCol = pa.refAligned.length) => {
    let s = s0
    for (let c = 0; c < pa.refAligned.length; c++) {
      const r = pa.refAligned[c], q = pa.queryAligned[c]
      const inside = c >= fromCol && c < toCol
      if (q !== '-') {
        if (inside) {
          if (r !== '-') emitPair(r, q, metaOf(b, s, seg))
          else emitQuery(q, metaOf(b, s, seg))
        }
        s++
      } else if (r !== '-' && inside) emitRef(r)
    }
  }
  const segOfBlock = (b: Block) => b.seg

  let spanStart = 0 // construct position (doubled coordinates) of the first construct base in the span
  let spanStartSet = false
  const markStart = (p: number) => { if (!spanStartSet) { spanStart = p; spanStartSet = true } }
  const anchorFrom = (b: Block) => b.mems[0].r
  const anchorTo = (b: Block) => { const l = b.mems[b.mems.length - 1]; return l.r + l.len }

  /** Inside one block: its anchors and the global fills between them. */
  const emitBlockCore = (b: Block) => {
    for (let k = 0; k < b.mems.length; k++) {
      const x = b.mems[k]
      if (k > 0) {
        const p = b.mems[k - 1]
        const qs = p.q + p.len, rs = p.r + p.len
        if (Math.abs(x.r - rs - (x.q - qs)) >= BIG_INDEL) emitBridge(b, qs, rs, x.q, x.r)
        else emitAligned(alignAffine(refSlice(rs, x.r), b.S.slice(qs, x.q), sc, NO_ENDS_FREE), b, qs, segOfBlock(b))
      }
      for (let t = 0; t < x.len; t++) emitPair(refAt(x.r + t), b.S[x.q + t], metaOf(b, x.q + t, segOfBlock(b)))
    }
  }
  /**
   * A LARGE indel between two anchors (30+ bp difference): read bases S[qs, qe) against construct
   * [rs, re). A global fill here spread the few read bases at a deletion's junction over the whole
   * deleted stretch, a scatter of small deletions with chance matches between them, claiming pieces
   * of the deleted region were present (pDC097xI, review 2026-11-03: ~100 junction bases over a
   * 9 kb deletion). So each anchor is extended only as far as the read bases reach, cut back under
   * strict scores, and what is left becomes ONE insertion (read bases matching neither side) and ONE
   * deletion (the construct stretch that is absent).
   */
  function emitBridge(b: Block, qs: number, rs: number, qe: number, re: number) {
    const seg = segOfBlock(b)
    const bits = b.S.slice(qs, qe)
    // from the left anchor
    const winR = Math.min(re - rs, margin(bits.length))
    const extR = alignAffine(refSlice(rs, rs + winR), bits, sc, RIGHT)
    const enR = extR.end ?? { i: 0, j: 0 }
    let ri = 0, qj = 0, coreCols = 0
    while (coreCols < extR.refAligned.length && (ri < enR.i || qj < enR.j)) {
      if (extR.refAligned[coreCols] !== '-') ri++
      if (extR.queryAligned[coreCols] !== '-') qj++
      coreCols++
    }
    const keepR = strictKeep(extR.refAligned.slice(0, coreCols), extR.queryAligned.slice(0, coreCols), false, BRIDGE_CLIP)
    let usedQ = 0, usedRef = 0
    for (let c = 0; c < keepR; c++) {
      if (extR.queryAligned[c] !== '-') usedQ++
      if (extR.refAligned[c] !== '-') usedRef++
    }
    emitAligned(extR, b, qs, seg, 0, keepR)
    // into the right anchor, with the read bases the left side did not take
    const rest = bits.slice(usedQ)
    const refRestFrom = rs + usedRef
    const winL = Math.min(re - refRestFrom, margin(rest.length))
    const extL = alignAffine(refSlice(re - winL, re), rest, sc, LEFT)
    const stL = extL.start ?? { i: 0, j: 0 }
    let skipRef = stL.i, skipQ = stL.j, col0 = 0
    while (col0 < extL.refAligned.length && (skipRef > 0 || skipQ > 0)) {
      if (extL.refAligned[col0] !== '-') skipRef--
      if (extL.queryAligned[col0] !== '-') skipQ--
      col0++
    }
    const coreLenL = extL.refAligned.length - col0
    const keepL = strictKeep(extL.refAligned.slice(col0), extL.queryAligned.slice(col0), true, BRIDGE_CLIP)
    const cutCol = col0 + (coreLenL - keepL)
    let clippedQ = 0, droppedRefL = 0
    for (let c = 0; c < cutCol; c++) {
      if (extL.queryAligned[c] !== '-') clippedQ++
      if (extL.refAligned[c] !== '-') droppedRefL++
    }
    // the read bases neither side matched: one insertion
    for (let t = 0; t < clippedQ; t++) emitQuery(rest[t], metaOf(b, qs + usedQ + t, seg))
    // the construct bases neither side reached: one deletion
    for (let p = refRestFrom; p < re - winL + droppedRefL; p++) emitRef(refAt(p))
    emitAligned(extL, b, qs + usedQ, seg, cutCol)
  }
  const LEFT: EndGaps = { refStart: true, queryStart: true, refEnd: false, queryEnd: false, localStart: true }
  const RIGHT: EndGaps = { refStart: false, queryStart: false, refEnd: true, queryEnd: true, localEnd: true }
  // A FEW BASES AT A READ'S OWN END ARE ALIGNED, NOT CLIPPED (issue #202, 13.11.2026). The local start /
  // end above stops before a miscalled first or last base, and what it leaves over was drawn as bases the
  // construct does not have: a one-base insertion (and a column of gaps through every other read) where
  // the read has a mismatch. Real case: pDK590 read 10251381 ended with "C inserted after 4674" and
  // counted 3 mismatches / 5 gaps where two independent aligners count 4 / 4. A soft clip is for a long
  // unmatched end (CLIP_MIN bases, see strictKeep); a shorter leftover is aligned with every read base
  // used, which is also what makes the score comparable with the full-matrix score further down.
  const LEFT_ALL: EndGaps = { refStart: true, queryStart: false, refEnd: false, queryEnd: false }
  const RIGHT_ALL: EndGaps = { refStart: false, queryStart: false, refEnd: true, queryEnd: false }
  const margin = (bits: number) => bits + 20 + Math.ceil(bits * 0.2)

  const blocks = items.filter((it): it is { kind: 'block'; block: Block } => it.kind === 'block').map((it) => it.block)
  const firstB = blocks[0]
  const lastB = blocks[blocks.length - 1]
  const lastAnchorEnd = anchorTo(lastB)

  // The left end of the first block: the read's leading bases, soft-clipped where they do not match.
  {
    // An inverted first block: the read's bases before its chain are forward bases (flipLead), numbered
    // in oriented coordinates from 0 and emitted without a block.
    const flipLead = firstB.flip
    const leadB = flipLead ? null : firstB
    const lead0 = flipLead ? 0 : firstB.sFrom
    const bits = flipLead ? oriented.slice(0, flipSpanOf(firstB)[0]) : firstB.S.slice(firstB.sFrom, firstB.mems[0].q)
    let lo = anchorFrom(firstB) - margin(bits.length)
    lo = Math.max(lo, lastAnchorEnd - n) // never more than once round
    if (!circular) lo = Math.max(0, lo)
    let ext = alignAffine(refSlice(lo, anchorFrom(firstB)), bits, sc, LEFT)
    let st = ext.start ?? { i: 0, j: 0 }
    if (st.j > 0 && st.j < CLIP_MIN) {
      ext = alignAffine(refSlice(lo, anchorFrom(firstB)), bits, sc, LEFT_ALL)
      st = ext.start ?? { i: 0, j: 0 }
    }
    let skipRef = st.i, skipQ = st.j, col = 0
    while (col < ext.refAligned.length && (skipRef > 0 || skipQ > 0)) {
      if (ext.refAligned[col] !== '-') skipRef--
      if (ext.queryAligned[col] !== '-') skipQ--
      col++
    }
    // A long unmatched lead-in is cut back (strictKeep): its bases are shown as bases the construct
    // does not have here, its construct bases stay unread.
    const coreLen = ext.refAligned.length - col
    const keep = strictKeep(ext.refAligned.slice(col), ext.queryAligned.slice(col), true)
    const cutCol = col + (coreLen - keep)
    let clippedQ = 0, droppedRef = 0
    for (let c = 0; c < cutCol; c++) {
      if (ext.queryAligned[c] !== '-') clippedQ++
      if (c >= col && ext.refAligned[c] !== '-') droppedRef++
    }
    // leading free query = clipped bases (shown as bases the construct lacks); leading free ref = not read
    for (let t = 0; t < clippedQ; t++) emitQuery(bits[t], metaOf(leadB, lead0 + t, -1))
    markStart(lo + st.i + droppedRef)
    emitAligned(ext, leadB, lead0, -1, cutCol)
  }
  markStart(anchorFrom(firstB))

  for (let k = 0; k < items.length; k++) {
    const it = items[k]
    if (it.kind === 'insert') {
      for (let o = it.from; o < it.to; o++) emitQuery(oriented[o], { given: givenOf(o), flip: isReversed, seg: it.seg })
      continue
    }
    const b = it.block
    emitBlockCore(b)
    const nextBlock = blocks[blocks.indexOf(b) + 1]
    const sBits0 = b.mems[b.mems.length - 1].q + b.mems[b.mems.length - 1].len
    const bits = b.S.slice(sBits0, b.sTo)
    if (!nextBlock && b.flip) {
      // An inverted last block: the read's bases after its chain are forward bases (flipTail). An item
      // that follows (bases matching elsewhere) owns its own bases; the tail ends where it begins.
      const tail0 = flipSpanOf(b)[1]
      const tailEnd = k + 1 < items.length ? starts[k + 1] : m
      const tailBits = oriented.slice(tail0, Math.max(tail0, tailEnd))
      let hi = anchorTo(b) + margin(tailBits.length)
      hi = Math.min(hi, spanStart + n)
      if (!circular) hi = Math.min(hi, n)
      let ext = alignAffine(refSlice(anchorTo(b), hi), tailBits, sc, RIGHT)
      let en = ext.end ?? { i: 0, j: 0 }
      if (en.j < tailBits.length && tailBits.length - en.j < CLIP_MIN) {
        ext = alignAffine(refSlice(anchorTo(b), hi), tailBits, sc, RIGHT_ALL)
        en = ext.end ?? { i: 0, j: 0 }
      }
      let ri = 0, qj = 0, coreCols = 0
      while (coreCols < ext.refAligned.length && (ri < en.i || qj < en.j)) {
        if (ext.refAligned[coreCols] !== '-') ri++
        if (ext.queryAligned[coreCols] !== '-') qj++
        coreCols++
      }
      const keep = strictKeep(ext.refAligned.slice(0, coreCols), ext.queryAligned.slice(0, coreCols), false)
      let keptQ = 0
      for (let c = 0; c < keep; c++) if (ext.queryAligned[c] !== '-') keptQ++
      emitAligned(ext, null, tail0, -1, 0, keep)
      for (let t = keptQ; t < tailBits.length; t++) emitQuery(tailBits[t], metaOf(null, tail0 + t, -1))
      continue
    }
    if (!nextBlock) {
      // The right end of the read.
      let hi = anchorTo(b) + margin(bits.length)
      hi = Math.min(hi, spanStart + n)
      if (!circular) hi = Math.min(hi, n)
      let ext = alignAffine(refSlice(anchorTo(b), hi), bits, sc, RIGHT)
      let en = ext.end ?? { i: 0, j: 0 }
      if (en.j < bits.length && bits.length - en.j < CLIP_MIN) {
        ext = alignAffine(refSlice(anchorTo(b), hi), bits, sc, RIGHT_ALL)
        en = ext.end ?? { i: 0, j: 0 }
      }
      // the scored part, then cut back like the lead-in (strictKeep)
      let ri = 0, qj = 0, coreCols = 0
      while (coreCols < ext.refAligned.length && (ri < en.i || qj < en.j)) {
        if (ext.refAligned[coreCols] !== '-') ri++
        if (ext.queryAligned[coreCols] !== '-') qj++
        coreCols++
      }
      const keep = strictKeep(ext.refAligned.slice(0, coreCols), ext.queryAligned.slice(0, coreCols), false)
      let keptQ = 0
      for (let c = 0; c < keep; c++) if (ext.queryAligned[c] !== '-') keptQ++
      emitAligned(ext, b, sBits0, segOfBlock(b), 0, keep)
      for (let t = keptQ; t < bits.length; t++) emitQuery(bits[t], metaOf(b, sBits0 + t, -1))
      continue
    }
    // Between this block and the next one in the construct: this block's trailing bases take what
    // they match from the left, the next block's leading bases from the right, and construct bases
    // neither side reaches stay a deletion.
    const gapFrom = anchorTo(b)
    const gapTo = anchorFrom(nextBlock)
    const extR = alignAffine(refSlice(gapFrom, Math.max(gapFrom, gapTo)), bits, sc, RIGHT)
    const en = extR.end ?? { i: 0, j: 0 }
    emitCore(extR, b, sBits0, en)
    for (let t = en.j; t < bits.length; t++) emitQuery(bits[t], metaOf(b, sBits0 + t, -1))
    // inserts between the two blocks come next in `items`; the next block's leading bases after them
    let kk = k + 1
    while (kk < items.length && items[kk].kind === 'insert') {
      const ins = items[kk] as { kind: 'insert'; from: number; to: number; seg: number }
      for (let o = ins.from; o < ins.to; o++) emitQuery(oriented[o], { given: givenOf(o), flip: isReversed, seg: ins.seg })
      kk++
    }
    k = kk - 1
    const leftBits = nextBlock.S.slice(nextBlock.sFrom, nextBlock.mems[0].q)
    const extL = alignAffine(refSlice(gapFrom + en.i, Math.max(gapFrom + en.i, gapTo)), leftBits, sc, LEFT)
    const st = extL.start ?? { i: 0, j: 0 }
    for (let t = 0; t < st.j; t++) emitQuery(leftBits[t], metaOf(nextBlock, nextBlock.sFrom + t, -1))
    for (let t = 0; t < st.i; t++) emitRef(refAt(gapFrom + en.i + t))
    let skipRef = st.i, skipQ = st.j, col = 0
    while (col < extL.refAligned.length && (skipRef > 0 || skipQ > 0)) {
      if (extL.refAligned[col] !== '-') skipRef--
      if (extL.queryAligned[col] !== '-') skipQ--
      col++
    }
    emitAligned(extL, nextBlock, nextBlock.sFrom, segOfBlock(nextBlock), col)
  }

  /** The columns of a right-hand extension up to where its scored part ends (`end`). */
  function emitCore(ext: PairAlignment, b: Block, s0: number, end: { i: number; j: number }) {
    let ri = 0, qj = 0, col = 0
    while (col < ext.refAligned.length && (ri < end.i || qj < end.j)) {
      if (ext.refAligned[col] !== '-') ri++
      if (ext.queryAligned[col] !== '-') qj++
      col++
    }
    emitAligned(ext, b, s0, segOfBlock(b), 0, col)
  }

  // ── an inverted stretch is shown AS IT STANDS IN THE CLONE ──────────────────────────────────────
  // It was aligned as its reverse complement to find WHERE it is; drawn that way it lined up with the
  // construct letter for letter and the read read "99.6 % identical" (2.16.45, reported as identical
  // while the alignment was wrong): a clone with a wrong-way insert looked perfect to
  // anyone who missed the band. So its columns are rewritten: the read's own bases, in read order,
  // laid one per construct column (no alignment between a stretch and the strand it does not match),
  // a surplus of read bases as an insertion at the stretch's end, a surplus of construct bases as a
  // deletion. The ordinary colouring then shows the difference; the band says why.
  for (let segId = 0; segId < segments.length; segId++) {
    if (segments[segId].kind !== 'inverted') continue
    let qi = 0, c0 = -1, c1 = -1, m0 = -1
    for (let c = 0; c < qCols.length; c++) {
      if (qCols[c] === '-') continue
      if (meta[qi].seg === segId) {
        if (c0 < 0) { c0 = c; m0 = qi }
        c1 = c
      }
      qi++
    }
    if (c0 < 0) continue
    const refBases: string[] = []
    const reads: Array<{ ch: string; mt: BaseMeta }> = []
    let mi = m0
    for (let c = c0; c <= c1; c++) {
      if (refCols[c] !== '-') refBases.push(refCols[c])
      if (qCols[c] !== '-') reads.push({ ch: qCols[c], mt: meta[mi++] })
    }
    // back to the read's own strand: reverse the order, complement each base
    const asRead = reads.reverse().map(({ ch, mt }) => ({ ch: reverseComplement(ch), mt: { ...mt, flip: isReversed, seg: segId } }))
    const newRef: string[] = [], newQ: string[] = []
    const k = Math.min(refBases.length, asRead.length)
    for (let t = 0; t < k; t++) { newRef.push(refBases[t]); newQ.push(asRead[t].ch) }
    for (let t = k; t < asRead.length; t++) { newRef.push('-'); newQ.push(asRead[t].ch) }
    for (let t = k; t < refBases.length; t++) { newRef.push(refBases[t]); newQ.push('-') }
    refCols.splice(c0, c1 - c0 + 1, ...newRef)
    qCols.splice(c0, c1 - c0 + 1, ...newQ)
    meta.splice(m0, reads.length, ...asRead.map((x) => x.mt))
  }

  // ── a read WITHOUT a structural finding gets the full optimum ───────────────────────────────────
  // Anchors can force a slightly worse path (a short chance anchor in a repeat: 4.5 points on
  // pGGZ001, structural-false-positive-gate). Where nothing structural was found (no segment, no gap
  // run of 30+), the read is aligned once more with the full matrix in a window round its placement,
  // and the better of the two is kept: such a read then gets exactly what the full-matrix aligner the
  // lab trusted gives it. A read WITH a structural finding keeps the anchored alignment, because there
  // the full matrix is exactly what smears it (review §7).
  {
    const anchoredRef = refCols.join(''), anchoredQ = qCols.join('')
    let lo = spanStart - 60
    let hi = spanStart + refCount + 60
    if (circular) { hi = Math.min(hi, lo + n) } else { lo = Math.max(0, lo); hi = Math.min(n, hi) }
    const anchoredScore = scoreAlignment(anchoredRef, anchoredQ, sc)
    if (!segments.length && !/-{30}/.test(anchoredRef) && !/-{30}/.test(anchoredQ) && fullMatrixIsWorthIt(hi - lo, m, anchoredScore, sc)) {
      const wd = alignAffine(refSlice(lo, hi), oriented, sc, ALL_ENDS_FREE)
      if (wd.score > anchoredScore + 1e-9) {
        refCols.length = 0; qCols.length = 0; meta.length = 0; refCount = 0
        const st = wd.start ?? { i: 0, j: 0 }, en = wd.end ?? { i: hi - lo, j: m }
        let ri = 0, qi = 0
        for (let c = 0; c < wd.refAligned.length; c++) {
          const r = wd.refAligned[c], q = wd.queryAligned[c]
          const refIn = r !== '-' && ri >= st.i && ri < en.i
          if (q !== '-') {
            const mt = { given: givenOf(qi), flip: isReversed, seg: -1 }
            if (refIn) emitPair(r, q, mt)
            else emitQuery(q, mt) // a read base hanging past the window: shown, as an insertion
            qi++
          } else if (refIn) emitRef(r)
          if (r !== '-') ri++
        }
        spanStart = lo + st.i
      }
    }
  }

  // ── onto the construct's axis ───────────────────────────────────────────────────────────────────
  const [spanRef, spanQ] = leftNormalizeGaps(refCols.join(''), qCols.join(''))
  const R0 = circular ? ((spanStart % n) + n) % n : spanStart
  const { framePair, frameMeta, originSplitAfterBase } = frameOfSpan(spanRef, spanQ, R0, ref.seq.slice(0, n), circular, meta)

  // ── another place the whole read fits as well ───────────────────────────────────────────────────
  const alternatives: Placement[] = []
  const refRange = (c: Chain): [number, number] => {
    const a = c.mems[0].r, l = c.mems[c.mems.length - 1]
    return [a, l.r + l.len]
  }
  const pr = refRange(primary)
  const overlapsPrimary = (a: number, b: number) => {
    for (const s of circular ? [-n, 0, n] : [0]) if (a + s < pr[1] && b + s > pr[0]) return true
    return false
  }
  const consider = (c: Chain | null, strand: 1 | -1) => {
    if (!c || c.score < ALT_FRACTION * primary.score) return
    const [a, b] = refRange(c)
    if (overlapsPrimary(a, b)) return
    alternatives.push({ refFrom: (((a % n) + n) % n) + 1, refTo: ((((b - 1) % n) + n) % n) + 1, strand })
  }
  consider(bestChain(memsO, ref, (x) => !usedO.has(`${x.q}:${x.r % n}`)), 1)
  consider(otherChain, -1)

  return {
    isReversed,
    framePair,
    statPair: [spanRef, spanQ],
    spanStart: R0,
    spanMeta: meta,
    meta: frameMeta,
    score: scoreAlignment(spanRef, spanQ, sc),
    originSplitAfterBase,
    segments,
    alternatives,
  }
}
