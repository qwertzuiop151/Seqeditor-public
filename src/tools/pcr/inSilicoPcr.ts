// In-silico PCR / primer-specificity (mispriming) check. Given a template (optionally circular)
// and a set of primers, find EVERY binding site of each primer and enumerate the PCR products
// (amplicons) any primer pair would make — surfacing off-target products a naive "does the primer
// match?" check misses. Motivating real case (pDC126, 8729 bp circular): oDC205's 3' end lands in a
// DUPLICATED lac/CAP motif, giving a 2nd site @2144 besides the intended @3084; paired with oDC204
// (rev, 3'@3024) the 2nd site yields a 960 bp product that out-competes the ~8.7 kb whole-plasmid
// amplification. Ground-truth reference: src/fixtures/pcr/pcrcheck_reference.py.
//
// WHY NOT reuse src/io/oligoMatch.ts: that finds only the LONGEST 3' suffix that aligns and stops,
// so it reports a primer's single best site — it would never surface a shorter secondary binding.
// Mispriming detection needs the opposite: a FIXED 3'-terminal window k (exact) and ALL its sites.
//
// Method (matches the reference exactly): the 3'-terminal k nt of a primer must match EXACTLY;
// the 5' portion is allowed to mismatch / flap (it is not required to anneal but IS incorporated
// into the product). Both strands, circular-aware (wrap over the origin).
//
// ONE case goes beyond the reference (review finding pcr2-05, 2026-11-24): two primers whose 3' ends have CROSSED, each 3' end lying inside the other
// primer's footprint (an amplicon shorter than the two annealing parts together, e.g. a 78 bp part in a Gibson plan). They prime on each other's extension
// products and make the union of the two primers; the reference, and this file until then, called that "no product" on a linear template and listed only the
// product that runs the long way round on a circular one.
//
// Pure + deterministic (no React/store) so it is unit-testable against the ground-truth numbers.

export interface PcrPrimer {
  name: string
  /** 5'->3' sequence. */
  sequence: string
}

export interface BindingSite {
  primer: string
  /** 1-based position on the TOP strand of the primer's 3'-terminal base (its extension origin). */
  pos3: number
  /** +1 = anneals to top strand, extends toward increasing coords (forward primer);
   *  -1 = anneals to bottom strand, extends toward decreasing coords (reverse primer). */
  strand: 1 | -1
  /** Full primer length (the whole oligo is incorporated into the product). */
  primerLen: number
}

export interface Amplicon {
  fwdPrimer: string
  revPrimer: string
  /** The forward site (extends clockwise) and reverse site (extends counter-clockwise). */
  fwdSite: BindingSite
  revSite: BindingSite
  /** Product size in bp (includes both primers' full length, i.e. any 5' flaps). */
  length: number
}

export interface PcrOptions {
  /** Exact 3'-terminal match length. Default 12; expose 10-15. */
  k?: number
  /** Drop enumerated products longer than this (bp). Default: no cap. */
  maxProductLen?: number
}

/**
 * The floor of the exact 3' match, and so of the primer length that is analysed (the window's "Exact 3′ match" control cannot go below it: PcrMatchControl.tsx
 * explains why, measured at 8 nt). A match shorter than this reports coincidences, not binding sites, so a primer below it is NOT placed (`shortPrimers`) where it
 * used to be matched over its whole length (`kk = min(k, length)`), every chance occurrence of "GGATCC" a binding site and 2 sites and 1 product become 10 and 25
 * (review finding pcr1-10). A caller that asks for a smaller `k` itself (a test on a 20 bp template) is not held to it.
 */
export const MATCH_K_MIN = 10

export interface PcrResult {
  k: number
  circular: boolean
  templateLen: number
  sites: BindingSite[]
  /** name -> number of binding sites (>1 = mispriming risk). */
  siteCountByPrimer: Record<string, number>
  /** Primers with more than one binding site, sorted by name. */
  multiSitePrimers: string[]
  /** All enumerated amplicons, sorted by length ascending. */
  amplicons: Amplicon[]
  /** Primers carrying an ambiguous base, which the exact 3'-anchored search cannot place. Listed
   *  so the user is told they were skipped, rather than silently getting no product for them. */
  degeneratePrimers: string[]
  /** Primers shorter than the floor of the exact 3' match (`MATCH_K_MIN`, or `k` when that is smaller): not placed, and named here like the degenerate ones. */
  shortPrimers: string[]
}

// Base cleaning + reverse complement come from the shared layer (src/util/dna.ts). This file used
// to strip `[^ACGT]`, which DELETED an ambiguous base and so shortened a degenerate primer — every
// amplicon size computed from it was then short by one base per degenerate position (§15.1 of the
// 2026-07-25 review). `cleanBases` never changes length silently; ambiguity is rejected explicitly
// below, because this matcher is exact. SCOPE (2026-07-25): degenerate primers are not
// used here, so that rejection is the intended final behaviour, not a missing feature.
import { cleanBases, isPureAcgt, revComp } from '../../util/dna'

/** Uppercase, RNA->DNA, strip whitespace/digits/punctuation. LETTERS are preserved. */
export function normalizeSeq(s: string): string {
  return cleanBases(s)
}

export const reverseComplement = revComp

/**
 * The primers with names that tell them apart. A PCR result is keyed by NAME (a row of the binding-site table, the pair a product is labelled with), so two
 * DIFFERENT primers under one name ("Primer 1" typed, and "Primer 1" of a cloning plan; two oligo lists holding one name over two sequences) became ONE row
 * with a false multiple-site mark and products read "Primer 1 + Primer 1" (review finding pcr1-04 / pcr2-02).
 *
 * The first primer keeps its name; a later one that carries another sequence gets "name (2)", "name (3)", ... (the first number that no name of the list
 * has). One name over the SAME sequence is one primer written twice and stays as it is.
 */
export function uniquePrimerNames(primers: readonly PcrPrimer[]): PcrPrimer[] {
  const used = new Set(primers.map((p) => p.name)) // a number that makes a name may not make one that the list has
  const held = new Set<string>() // names that a primer of the result carries
  const assigned = new Map<string, string>() // `${name}\0${sequence}` -> the name that primer carries in the result
  return primers.map((p) => {
    const key = `${p.name}\0${normalizeSeq(p.sequence)}`
    const known = assigned.get(key)
    if (known !== undefined) return known === p.name ? p : { ...p, name: known }
    let name = p.name
    if (held.has(name)) {
      let n = 2
      while (used.has(`${p.name} (${n})`)) n++
      name = `${p.name} (${n})`
      used.add(name)
    }
    held.add(name)
    assigned.set(key, name)
    return name === p.name ? p : { ...p, name }
  })
}

/** All start indices of `needle` in `hay` (overlapping matches). */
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
 * Every 3'-anchored binding site of one primer on both strands. The 3'-terminal `k` nt must match
 * exactly; sites are reported by the 1-based top-strand position of the primer's 3' base.
 *   forward: last-k appears verbatim on the top strand -> 3' base = right edge of that match.
 *   reverse: last-k appears as its reverse-complement on the top strand -> 3' base = left edge.
 * Circular templates search a wrapped copy so a site spanning the origin is found once.
 */
export function findBindingSites(
  template: string,
  circular: boolean,
  primer: PcrPrimer,
  k = 12,
): BindingSite[] {
  const seq = normalizeSeq(template)
  const N = seq.length
  const p = normalizeSeq(primer.sequence)
  const kk = Math.min(k, p.length)
  if (N === 0 || kk === 0) return []
  // An ambiguous base cannot be placed by an exact 3'-anchored search. Report no site rather than
  // deleting the base and computing amplicon sizes from a primer the user never ordered.
  if (!isPureAcgt(p)) return []

  const t = p.slice(p.length - kk) // 3'-terminal window
  const tRc = reverseComplement(t)
  // Wrap by (kk-1) so an origin-spanning window is matched exactly once (starts filtered to < N).
  const hay = circular ? seq + seq.slice(0, Math.max(0, kk - 1)) : seq

  const sites: BindingSite[] = []
  const seen = new Set<string>()
  const push = (pos3: number, strand: 1 | -1) => {
    const key = `${pos3}:${strand}`
    if (seen.has(key)) return
    seen.add(key)
    sites.push({ primer: primer.name, pos3, strand, primerLen: p.length })
  }

  for (const m of indicesOf(hay, t)) {
    if (m >= N) continue
    push(((m + kk - 1) % N) + 1, 1) // forward: 3' base at right edge of the match
  }
  for (const m of indicesOf(hay, tRc)) {
    if (m >= N) continue
    push((m % N) + 1, -1) // reverse: 3' base at left edge of the rc-match
  }
  sites.sort((a, b) => a.pos3 - b.pos3 || a.strand - b.strand)
  return sites
}

/**
 * Product size of one forward site and one reverse site that lies DOWNSTREAM of it: LpA + LpB - 1 + ((b - a) mod N), where a is the forward 3'
 * position and b the reverse 3' position (1-based, top strand). The ONE definition of this size, used by the enumeration below and by
 * `primersForRegion` to rank pairs before they are simulated. null = no downstream product (linear template, reverse site upstream of the forward one;
 * what two primers whose 3' ends crossed make is `crossedAmpliconLength`).
 */
export function ampliconLength(a: number, b: number, fwdLen: number, revLen: number, templateLen: number, circular: boolean): number | null {
  const arc = circular ? (((b - a) % templateLen) + templateLen) % templateLen : b - a
  if (!circular && arc < 0) return null
  return fwdLen + revLen - 1 + arc
}

/**
 * The product of two primers whose 3' ends have CROSSED: the reverse primer's 3' base `b` lies d = a - b >= 1 bases BEHIND the forward primer's 3' base `a`
 * (1-based top-strand positions, as above). Each primer then anneals to the extension product of the other as well as to the template, and the product runs
 * from the forward primer's 5' end to the reverse primer's 5' end: LpA + LpB - 1 - d. null when there is none:
 *  - each primer must have bases of the other to extend over (d <= the shorter primer - 2): the 3' end has to lie inside the other primer's footprint AND the
 *    other primer has to reach beyond it, else nothing is synthesized and the two only anneal (fully complementary primers: a duplex of the two, no product);
 *  - the 3'-terminal k bases of each primer must match what they anneal to in the other primer's product, and where that lies inside the other primer
 *    that is the other PRIMER's base, not the template's (a tail over the overlap that disagrees makes no product).
 * On a circular template this product comes in addition to the one that runs the long way round.
 *
 * `fwd` and `rev` are the cleaned 5'->3' primer sequences; k is the exact 3' match of the PCR.
 */
export function crossedAmpliconLength(a: number, b: number, fwd: string, rev: string, k: number, templateLen: number, circular: boolean): number | null {
  const d = circular ? (((a - b) % templateLen) + templateLen) % templateLen : a - b
  if (d < 1 || d > Math.min(fwd.length, rev.length) - 2) return null
  const revTop = revComp(rev) // the reverse primer on the top strand: its first base lies at position b
  const kFwd = Math.min(k, fwd.length)
  const kRev = Math.min(k, rev.length)
  for (let x = 0; x <= d; x++) {
    // position p = b + x: base x of the reverse primer (top strand), base d - x short of the end of the forward primer
    const inFwd3 = d - x < kFwd // p lies in the forward primer's 3'-terminal k bases
    const inRev3 = x < kRev // p lies in the reverse primer's 3'-terminal k bases
    if (!inFwd3 && !inRev3) continue
    if (fwd[fwd.length - 1 - (d - x)] !== revTop[x]) return null
  }
  return fwd.length + rev.length - 1 - d
}

/**
 * Full analysis: sites for every primer + every amplicon any (forward site, reverse site) pair
 * makes. Product length = LpA + LpB - 1 + ((b - a) mod N), where a = forward 3' pos, b = reverse
 * 3' pos, so the clockwise arc from the forward primer to the reverse primer is measured (this
 * yields BOTH the intended whole-plasmid product AND any short off-target from the same pair).
 * Linear templates only pair forward-before-reverse (a <= b), with no wrap; the one other product, of primers whose 3' ends
 * crossed (`crossedAmpliconLength`), is listed on both topologies.
 *
 * The primers are told apart by name first (`uniquePrimerNames`): the result is keyed by name.
 */
export function inSilicoPcr(
  template: string,
  circular: boolean,
  primers: PcrPrimer[],
  opts: PcrOptions = {},
): PcrResult {
  const seq = normalizeSeq(template)
  const N = seq.length
  const k = Math.max(1, opts.k ?? 12)

  const sites: BindingSite[] = []
  const siteCountByPrimer: Record<string, number> = {}
  const degeneratePrimers: string[] = []
  const shortPrimers: string[] = []
  const floor = Math.min(k, MATCH_K_MIN)
  const basesOf = new Map<string, string>() // name -> cleaned 5'->3' sequence of every primer that was searched (the names are unique here)
  for (const p of uniquePrimerNames(primers)) {
    const clean = normalizeSeq(p.sequence)
    if (!isPureAcgt(clean)) {
      degeneratePrimers.push(p.name)
      continue
    }
    if (clean.length < floor) {
      shortPrimers.push(p.name)
      continue
    }
    const s = findBindingSites(seq, circular, p, k)
    siteCountByPrimer[p.name] = s.length
    basesOf.set(p.name, clean)
    sites.push(...s)
  }

  const fwd = sites.filter((s) => s.strand === 1)
  const rev = sites.filter((s) => s.strand === -1)
  const amplicons: Amplicon[] = []
  for (const f of fwd) {
    for (const r of rev) {
      const lengths: number[] = []
      const downstream = ampliconLength(f.pos3, r.pos3, f.primerLen, r.primerLen, N, circular)
      if (downstream !== null) lengths.push(downstream) // linear: the reverse site has to lie downstream of the forward one
      const crossed = crossedAmpliconLength(f.pos3, r.pos3, basesOf.get(f.primer)!, basesOf.get(r.primer)!, k, N, circular)
      if (crossed !== null) lengths.push(crossed)
      for (const length of lengths) {
        if (opts.maxProductLen != null && length > opts.maxProductLen) continue
        amplicons.push({ fwdPrimer: f.primer, revPrimer: r.primer, fwdSite: f, revSite: r, length })
      }
    }
  }
  amplicons.sort((x, y) => x.length - y.length)

  const multiSitePrimers = Object.entries(siteCountByPrimer)
    .filter(([, n]) => n > 1)
    .map(([name]) => name)
    .sort()

  return { k, circular, templateLen: N, sites, siteCountByPrimer, multiSitePrimers, amplicons, degeneratePrimers, shortPrimers }
}
