// Seed and chain: where does a read sit on the construct, and in how many pieces?
//
// WHY (critical review 2026-11-03, docs/plans/SeqEditor_Alignment-Verification_Plan.md §7): one
// alignment matrix over the whole construct cannot report a structural change as what it is. Under
// the inherited scores two unrelated sequences earn +0.61 per base, so a large deletion, a foreign
// insertion or an inverted fragment came out as a smear of invented point mutations; four of the
// eight real KFI clones carry an inverted fragment and were shown that way. The field's answer
// (minimap2; the seeding step of Tracy, Rausch et al. 2020) is to find exact anchors first, chain the
// ones that lie in the same order in read and construct, and align base by base only BETWEEN anchors.
//
// Anchors are maximal exact matches seeded from the construct's 10-mer index that the oligo matcher
// already builds (`io/oligoMatch.ts prepareHost`). A chain allows the diagonal to jump: the jump is an
// indel, and its cost grows with the LOG of its size, so a 1.5 kb deletion between two well anchored
// flanks costs as much as ~33 matched bases instead of being cheaper to smear. A circular construct
// is chained in doubled coordinates, so a read crossing the origin is simply a chain across the join.
import { prepareHost, seedSites, SEED_CODE, SEED_K, type HostIndex } from '../io/oligoMatch'

/** An exact match: read[q, q+len) === construct[r, r+len) (r < n; for a circle it may run past n). */
export interface Mem {
  q: number
  r: number
  len: number
}

export interface RefIndex {
  ix: HostIndex
  /** construct, upper case */
  seq: string
  n: number
  circular: boolean
}

/** Anchors shorter than this are not used: in a 364 kb genome a random 14-mer matches ~3x per read. */
export const MIN_MEM = 14
/** A seed occurring more often than this (low complexity, repeats) is skipped. */
const MAX_OCC = 64
/**
 * A chain must anchor at least this many bases to be believed. 20 since 13.11.2026 (issue #202; it was
 * 30): read 10251375 of pDK590, 282 bases with 14 N, has ONE exact stretch with the construct, 25 bases
 * at 768-792, where it crosses into 203 foreign bases. Below the limit it went to the full-matrix
 * fallback, which drew it 1,100 bp away (1864-2227, 55.7 % identical, 45 mismatches, 118 gaps) inside
 * the stretch the three other reads of that clone show as deleted. An exact 20-mer is not a chance hit:
 * expected per 1 kb read on both strands of a 10 kb construct 2e-5, of a 500 kb one 9e-4.
 */
export const MIN_CHAIN = 20
/** How far back the chaining looks for a predecessor (anchors sorted by read position). */
const LOOKBACK = 400

export function indexReference(reference: string, circular: boolean, longestRead: number): RefIndex {
  const ix = prepareHost(reference, circular, Math.max(longestRead, SEED_K) + 1, { minIndexedLength: 0 })
  return { ix, seq: ix.host, n: ix.n, circular }
}

/** All maximal exact matches of `read` in the construct of length >= minLen. */
export function findMems(ref: RefIndex, read: string, minLen = MIN_MEM): Mem[] {
  const { ix, n, circular } = ref
  const m = read.length
  if (!ix.off || m < SEED_K) return []
  const hay = ix.hay
  const mems: Mem[] = []
  // Per diagonal (modulo n on a circle, so a match found across the join is not found again from
  // its far side), the read index up to which it is already covered by a found match.
  const reach = new Map<number, number>()
  const mask = (1 << (2 * SEED_K)) - 1
  let code = 0
  let valid = 0
  for (let e = 0; e < m; e++) {
    const c = SEED_CODE[read[e]]
    if (c === undefined) {
      valid = 0
      code = 0
      continue
    }
    code = ((code << 2) | c) & mask
    if (++valid < SEED_K) continue
    const i = e - SEED_K + 1
    const sites = seedSites(ix, code)
    if (sites.length > MAX_OCC) continue
    for (let s = 0; s < sites.length; s++) {
      const p = sites[s]
      if (circular && p >= n) continue // the same bases as p - n
      const diag = circular ? (((p - i) % n) + n) % n : p - i
      const covered = reach.get(diag)
      if (covered !== undefined && covered > i) continue
      let l = 0
      while (i - l - 1 >= 0 && p - l - 1 >= 0 && read.charCodeAt(i - l - 1) === hay.charCodeAt(p - l - 1)) l++
      let len = SEED_K
      while (i + len < m && p + len < hay.length && read.charCodeAt(i + len) === hay.charCodeAt(p + len)) len++
      reach.set(diag, i + len)
      if (l + len >= minLen) mems.push({ q: i - l, r: p - l, len: l + len })
    }
  }
  return mems
}

/** The cost of a diagonal jump of `indel` bases between two anchors, in matched-base units. */
export function chainGapCost(indel: number): number {
  return indel === 0 ? 0 : 4 + 2 * Math.log2(indel) + 0.005 * indel
}

export interface Chain {
  mems: Mem[]
  /** Anchored bases minus jump costs. */
  score: number
}

/**
 * The best chain through `mems`. On a circle the anchors are also offered at r + n, and a chain may
 * cover at most n construct bases (a read longer than the plasmid keeps its overhang outside).
 * `allow` filters which anchors may be used (a second, independent chain is asked for by excluding
 * the first one's anchors).
 */
export function bestChain(mems: Mem[], ref: RefIndex, allow: (m: Mem) => boolean = () => true): Chain | null {
  const { n, circular } = ref
  type P = { q: number; r: number; len: number; src: Mem }
  const pts: P[] = []
  for (const x of mems) {
    if (!allow(x)) continue
    pts.push({ q: x.q, r: x.r, len: x.len, src: x })
    if (circular) pts.push({ q: x.q, r: x.r + n, len: x.len, src: x })
  }
  if (!pts.length) return null
  pts.sort((a, b) => a.q - b.q || a.r - b.r)
  const k = pts.length
  const f = new Float64Array(k)
  const prev = new Int32Array(k).fill(-1)
  const start = new Float64Array(k) // construct start of the chain ending here
  let best = -1
  for (let j = 0; j < k; j++) {
    const pj = pts[j]
    f[j] = pj.len
    start[j] = pj.r
    const qej = pj.q + pj.len
    const rej = pj.r + pj.len
    for (let i = j - 1; i >= 0 && i >= j - LOOKBACK; i--) {
      const pi = pts[i]
      if (pi.q >= pj.q || pi.r >= pj.r) continue
      const qei = pi.q + pi.len
      const rei = pi.r + pi.len
      if (qej <= qei || rej <= rei) continue
      if (rej - start[i] > n) continue // more than once round the construct
      const gain = Math.min(pj.len, qej - qei, rej - rei)
      const indel = Math.abs(pj.r - pj.q - (pi.r - pi.q))
      if (indel > n) continue
      const s = f[i] + gain - chainGapCost(indel)
      if (s > f[j]) {
        f[j] = s
        prev[j] = i
        start[j] = start[i]
      }
    }
    if (best < 0 || f[j] > f[best]) best = j
  }
  const chain: Mem[] = []
  for (let j = best; j >= 0; j = prev[j]) chain.push({ q: pts[j].q, r: pts[j].r, len: pts[j].len })
  chain.reverse()
  // Canonical position: the chain starts inside the construct.
  if (circular && chain[0].r >= n) for (const c of chain) c.r -= n
  // Never more than once round, also WITHIN one anchor: a read longer than the plasmid can match a
  // few more bases at the start again by chance, and that bit belongs to its overhang, not to a
  // second turn (found by the pDC0114 case: a map 85 bases shorter than its assembly).
  if (circular) {
    const limit = chain[0].r + n
    for (const c of chain) if (c.r + c.len > limit) c.len = Math.max(0, limit - c.r)
    while (chain.length && chain[chain.length - 1].len === 0) chain.pop()
  }
  // Overlapping neighbours (an indel inside a homopolymer gives two maximal matches sharing bases):
  // the later one starts where the earlier one ends.
  const clean: Mem[] = []
  for (const c of chain) {
    const last = clean[clean.length - 1]
    if (last) {
      const o = Math.max(last.q + last.len - c.q, last.r + last.len - c.r, 0)
      if (o >= c.len) continue
      if (o > 0) {
        c.q += o
        c.r += o
        c.len -= o
      }
    }
    clean.push(c)
  }
  return { mems: clean, score: f[best] }
}

/** The ids of a chain's anchors, for asking for a second chain without them. */
export function anchoredBases(chain: Chain): number {
  return chain.mems.reduce((s, m) => s + m.len, 0)
}
