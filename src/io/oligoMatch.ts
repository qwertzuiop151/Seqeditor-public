// issue #36 — match a list of oligos (name + 5'->3' sequence, e.g. from an Excel oligo table)
// against an open construct and report where each one sits, so they can be auto-annotated
// as primers. Pure + deterministic (no React/store) so the matching is unit-testable.
//
// Two modes (the user picks):
//   'full'      — the WHOLE oligo must appear (forward or reverse-complement) in the
//                 construct. Use when the oligo (incl. any 5' tail/overhang) was fully
//                 incorporated into the finished plasmid.
//   'anchored3' — the longest 3' SUFFIX of the oligo (>= minAnchor bp) that appears. Use
//                 when only the 3' annealing region sits in the template and the 5' tail
//                 (restriction site / overhang) does not — the common design case (the
//                 sample table even annotates "16 fitting bases").
//
// A primer is 3'-anchored biologically: it extends from its 3' end, and the 5' end carries
// the tail. So the annealing region is always a 3' suffix of the oligo. A forward primer's
// suffix appears verbatim on the top strand; a reverse primer's suffix appears as its
// reverse-complement on the top strand (the primer then binds the bottom strand). 'full' is
// just the special case where the required suffix length equals the whole oligo.

export interface Oligo {
  name: string
  sequence: string
}

export type MatchMode = 'full' | 'anchored3'

export interface OligoHit {
  name: string
  start: number // 0-based inclusive, top-strand construct coords
  end: number // 0-based inclusive; end < start marks an origin-spanning (circular) hit
  strand: 1 | -1
  forward: boolean
  matchLen: number // bases aligned (== oligo length in 'full' mode)
  oligoLen: number // full oligo length (so the UI can show "N of M bases")
}

export interface MatchOptions {
  mode?: MatchMode
  /** Minimum 3' suffix length accepted in 'anchored3' mode (ignored in 'full'). */
  minAnchor?: number
  /** Skip oligos whose normalized length is below this (avoids spurious short hits). */
  minOligoLen?: number
}

// Base cleaning + reverse complement come from the shared layer (src/util/dna.ts).
//
// This used to `.replace(/[^ACGT]/g, '')`, which DELETED a degenerate base rather than rejecting
// it: a degenerate oligo silently became a shorter, different oligo, matched somewhere it does not
// bind, and was reported as a FULL-LENGTH hit (measured 2026-07-25). `cleanBases` strips only
// non-letters, so nothing changes length behind the caller's back, and `isPureAcgt` decides
// explicitly — this matcher is exact (indexOf), so it cannot honour an ambiguous base and says so
// instead of guessing. SCOPE (2026-07-25): the lab does not use degenerate primers, so exact
// matching is the right semantics and IUPAC matching is deliberately NOT built; a non-ACGT letter
// here is a data error worth reporting.
import { cleanBases, degenerateBasesIn, isPureAcgt, revComp } from '../util/dna'
import { offsetInRange, rangeLength } from '../util/rangeGeometry'

// ---------------------------------------------------------------------------------------------
// THE ENGINE (sweep 2026-09-27). The first version asked `indexOf` once per suffix length and per
// orientation, and rebuilt the upper-cased, origin-padded construct for every one of those calls.
// Measured on 494 kb x 2000 oligos: 3.0 s ('full') and 12.3 s ('anchored3'), synchronously in the
// dialog. Now the construct is prepared ONCE and every 10-mer in it is indexed (`HostIndex`); an
// oligo is found by looking up ONE 10-mer at its 3' end and extending from each candidate site.
// Same answer by construction: every occurrence of a suffix of length L >= 10 contains that 3'
// 10-mer, so the candidates are a superset, and the extension decides exactly which L each site
// reaches. `oligoMatch.engine.test.ts` holds it against the previous implementation, kept there as
// the oracle, over random constructs and the real oligo tables.
// ---------------------------------------------------------------------------------------------

const K = 10
const CODE: Record<string, number> = { A: 0, C: 1, G: 2, T: 3 }

/** The construct, upper-cased and padded past its origin once, with every K-mer's positions. */
export interface HostIndex {
  host: string
  n: number
  /** `host` plus its first bases again when circular, so a hit may run across the origin. */
  hay: string
  /** Counting-sort layout: positions of K-mer `code` are `pos[off[code] .. off[code + 1])`. */
  off: Uint32Array | null
  pos: Int32Array | null
}

/**
 * Below this many bases the direct scan is cheaper than building the 4 MB index (measured: the
 * index costs ~1.5 ms to allocate; scanning a plasmid for one oligo costs microseconds).
 */
export const MIN_INDEXED_LENGTH = 20000

/** Prepare a construct for matching oligos up to `maxLen` bases long. */
export function prepareHost(
  constructSeq: string,
  circular: boolean,
  maxLen: number,
  opts: { minIndexedLength?: number } = {},
): HostIndex {
  const host = constructSeq.toUpperCase()
  const n = host.length
  const pad = circular ? Math.min(n, Math.max(0, maxLen - 1)) : 0
  const hay = pad ? host + host.slice(0, pad) : host
  if (hay.length < K || hay.length < (opts.minIndexedLength ?? MIN_INDEXED_LENGTH)) {
    return { host, n, hay, off: null, pos: null }
  }
  const size = 1 << (2 * K)
  const mask = size - 1
  const codes = new Int32Array(hay.length - K + 1).fill(-1)
  let code = 0
  let valid = 0 // bases since the last non-ACGT character
  for (let i = 0; i < hay.length; i++) {
    const c = CODE[hay[i]]
    if (c === undefined) {
      valid = 0
      code = 0
      continue
    }
    code = ((code << 2) | c) & mask
    if (++valid >= K) codes[i - K + 1] = code
  }
  const off = new Uint32Array(size + 1)
  for (const c of codes) if (c >= 0) off[c + 1]++
  for (let i = 0; i < size; i++) off[i + 1] += off[i]
  const fill = off.slice(0, size)
  const pos = new Int32Array(off[size])
  for (let i = 0; i < codes.length; i++) if (codes[i] >= 0) pos[fill[codes[i]]++] = i
  return { host, n, hay, off, pos }
}

function kmerCode(s: string): number {
  let code = 0
  for (let i = 0; i < K; i++) code = (code << 2) | CODE[s[i]]
  return code
}

function candidates(ix: HostIndex, kmer: string): Int32Array {
  const c = kmerCode(kmer)
  return ix.pos!.subarray(ix.off![c], ix.off![c + 1])
}

/** The seed length of the index (the read aligner seeds its anchor chains from it, align/anchorChain.ts). */
export const SEED_K = K
/** 2-bit code of a base for `seedSites` (A0 C1 G2 T3), undefined for anything else. */
export const SEED_CODE: Readonly<Record<string, number>> = CODE
/** Start positions in `ix.hay` of the SEED_K-mer with this 2-bit code. Needs an indexed host. */
export function seedSites(ix: HostIndex, code: number): Int32Array {
  return ix.pos!.subarray(ix.off![code], ix.off![code + 1])
}

// All start indices of `needle` in `hay` (overlapping) — the path for needles shorter than K.
function indicesOf(hay: string, needle: string): number[] {
  const res: number[] = []
  if (!needle) return res
  let i = hay.indexOf(needle)
  while (i !== -1) {
    res.push(i)
    i = hay.indexOf(needle, i + 1)
  }
  return res
}

/**
 * Match one oligo against a prepared construct. Returns every hit at the LONGEST suffix length that
 * aligns (per orientation) — in 'full' mode that length is the whole oligo, so a partial oligo
 * yields nothing. Forward and reverse are reported independently (an oligo can hit both), forward
 * first, each in ascending start order.
 */
export function matchOligoIn(ix: HostIndex, oligo: Oligo, opts: MatchOptions = {}): OligoHit[] {
  const mode = opts.mode ?? 'full'
  const minAnchor = Math.max(1, opts.minAnchor ?? 15)
  const minOligoLen = Math.max(1, opts.minOligoLen ?? 10)
  const O = cleanBases(oligo.sequence)
  const m = O.length
  const { n, hay } = ix
  if (m < minOligoLen || n === 0) return []
  // An ambiguous base cannot be matched by an exact aligner. Return nothing rather than dropping
  // the base and reporting the remainder as a hit; matchOligos counts these so the UI can say why.
  if (!isPureAcgt(O)) return []
  const lo = mode === 'full' ? m : Math.min(minAnchor, m)
  const hits: OligoHit[] = []
  const push = (i: number, L: number, forward: boolean) => {
    const rawEnd = i + L - 1
    hits.push({
      name: oligo.name,
      start: i,
      end: rawEnd >= n ? rawEnd - n : rawEnd,
      strand: forward ? 1 : -1,
      forward,
      matchLen: L,
      oligoLen: m,
    })
  }

  if (lo < K || !ix.off) {
    // Short needle or small construct: scan per length, longest first (the original algorithm,
    // on the prepared hay).
    for (const forward of [true, false] as const) {
      for (let L = m; L >= lo; L--) {
        const suffix = O.slice(m - L)
        const needle = forward ? suffix : revComp(suffix)
        const starts = indicesOf(hay, needle).filter((i) => i < n)
        if (starts.length === 0) continue
        for (const i of starts) push(i, L, forward)
        break
      }
    }
    return hits
  }

  // FORWARD: suffix_L of O occurs on the top strand ENDING at e. Anchor = O's last K bases.
  {
    const sites: { e: number; hi: number }[] = []
    let best = 0
    for (const a of candidates(ix, O.slice(m - K))) {
      const e = a + K - 1
      let ext = K
      while (ext < m && e - ext >= 0 && hay[e - ext] === O[m - 1 - ext]) ext++
      // The start e - L + 1 must lie inside the construct, which bounds L from below.
      if (ext < Math.max(lo, e - n + 2)) continue
      sites.push({ e, hi: ext })
      if (ext > best) best = ext
    }
    const starts: number[] = []
    for (const s of sites) {
      const start = s.e - best + 1
      if (s.hi >= best && start >= 0 && start < n) starts.push(start)
    }
    starts.sort((x, y) => x - y)
    for (const i of starts) push(i, best, true)
  }
  // REVERSE: revComp(suffix_L) = prefix_L of R = revComp(O), occurring on the top strand FROM i.
  {
    const R = revComp(O)
    const sites: { i: number; hi: number }[] = []
    let best = 0
    for (const i of candidates(ix, R.slice(0, K))) {
      if (i >= n) continue
      let ext = K
      while (ext < m && i + ext < hay.length && hay[i + ext] === R[ext]) ext++
      if (ext < lo) continue
      sites.push({ i, hi: ext })
      if (ext > best) best = ext
    }
    const starts = sites.filter((s) => s.hi >= best).map((s) => s.i)
    starts.sort((x, y) => x - y)
    for (const i of starts) push(i, best, false)
  }
  return hits
}

/** Match one oligo (prepares the construct for this single call). */
export function matchOligo(
  constructSeq: string,
  circular: boolean,
  oligo: Oligo,
  opts: MatchOptions = {},
): OligoHit[] {
  return matchOligoIn(prepareHost(constructSeq, circular, cleanBases(oligo.sequence).length), oligo, opts)
}

export interface OligoMatchResult {
  hits: OligoHit[]
  matchedOligos: number // distinct oligo NAMES with >= 1 hit
  totalOligos: number // oligos considered (after the minOligoLen filter)
  /** Oligos carrying an ambiguous base (R, Y, N …), which an EXACT matcher cannot place. Reported
   *  so the user learns their degenerate primers were left out instead of quietly getting no hit —
   *  the previous code deleted the ambiguous base and produced a confident WRONG hit instead. */
  degenerateOligos: { name: string; bases: string[] }[]
}

/**
 * issue #89 — keep only the hits that lie ENTIRELY inside `sel`, so a selection scopes what gets
 * annotated. Both the hit and the selection may span the origin, and either may be the one that
 * wraps; comparing raw start/end numbers gets that wrong in both directions. So containment is
 * measured in OFFSETS along the selection (`offsetInRange` is origin-aware): where the hit begins
 * inside the selection, plus its length, must still fit within the selection's length.
 *
 * A partially overlapping hit is DROPPED rather than clipped — a primer annotation covering half a
 * primer is not a smaller truth, it is a wrong one.
 */
export function hitsWithinSelection(
  hits: OligoHit[],
  sel: { start: number; end: number } | null,
  seqLen: number,
): OligoHit[] {
  if (!sel || sel.start < 0 || sel.end < 0 || seqLen <= 0) return hits
  const selLen = rangeLength(sel.start, sel.end, seqLen)
  // A selection of every base (Ctrl+A) contains every hit, also one across the origin of a ring: the offset rule below cannot place
  // a hit that leaves the selection's end and comes back at its start (whole-app review, packet 3).
  if (selLen >= seqLen) return hits
  return hits.filter((h) => {
    const offset = offsetInRange(h.start, sel.start, sel.end, seqLen)
    if (offset === null) return false
    return offset + rangeLength(h.start, h.end, seqLen) <= selLen
  })
}

/** Match every oligo in the list; hits are flattened and de-duplicated by (name,start,strand). */
export function matchOligos(
  constructSeq: string,
  circular: boolean,
  oligos: Oligo[],
  opts: MatchOptions = {},
): OligoMatchResult {
  const minOligoLen = Math.max(1, opts.minOligoLen ?? 10)
  const seen = new Set<string>()
  const hits: OligoHit[] = []
  const matched = new Set<string>()
  const degenerateOligos: { name: string; bases: string[] }[] = []
  let considered = 0
  // Prepare the construct ONCE for the longest oligo in the list (see THE ENGINE above).
  let maxLen = 0
  for (const o of oligos) maxLen = Math.max(maxLen, cleanBases(o.sequence).length)
  // Many oligos against one construct: index it whatever its length (performance review 04.11.2026). Below
  // MIN_INDEXED_LENGTH the construct was scanned once PER OLIGO; pDC126f (8.7 kb) x 2198 oligos, 3'-anchored:
  // 891 ms scanning, 9 ms indexed, same hits (oligoMatch.engine.test.ts holds the two routes equal).
  const ix = prepareHost(constructSeq, circular, maxLen, oligos.length > 50 ? { minIndexedLength: 0 } : {})
  for (const o of oligos) {
    const cleaned = cleanBases(o.sequence)
    if (cleaned.length < minOligoLen) continue
    considered++
    if (!isPureAcgt(cleaned)) {
      degenerateOligos.push({ name: o.name, bases: degenerateBasesIn(cleaned) })
      continue
    }
    for (const h of matchOligoIn(ix, o, opts)) {
      // NUL separator: it cannot occur in an oligo name, so no name can forge a collision. Must be
      // the ESCAPE, not a raw byte — a literal NUL makes git treat the file as binary.
      const key =`${h.name}\u0000${h.start}\u0000${h.strand}`
      if (seen.has(key)) continue
      seen.add(key)
      hits.push(h)
      matched.add(h.name)
    }
  }
  return { hits, matchedOligos: matched.size, totalOligos: considered, degenerateOligos }
}
