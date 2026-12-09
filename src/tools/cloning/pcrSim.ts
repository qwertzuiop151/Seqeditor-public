// In-silico PCR that returns the product SEQUENCE (inSilicoPcr.ts finds the sites and the lengths; the cloning planners
// have to read what the product says, tails included). The 3'-terminal k nt of a primer anneal exactly; the 5' part is a
// flap and is incorporated. Both primers' sites are enumerated, so a second site shows up as a second product.
import { findBindingSites } from '../pcr/inSilicoPcr'
import { revComp } from '../../util/dna'
import { circSlice, mod } from '../../util/circular'

interface PcrProduct {
  sequence: string
  /** 0-based index of the forward primer's 3' base on the template. */
  forward3: number
  /** 0-based index of the reverse primer's 3' base on the template (its left edge). */
  reverse3: number
}

/** Every product the pair makes on `template` (top strand given 5' to 3'). k = exact 3'-anchored match length. */
export function pcrProducts(template: string, circular: boolean, forward: string, reverse: string, k = 12): PcrProduct[] {
  const t = template.toUpperCase()
  const f = forward.toUpperCase()
  const r = reverse.toUpperCase()
  const reverseTop = revComp(r)
  const n = t.length
  const fs = findBindingSites(t, circular, { name: 'f', sequence: f }, k).filter((s) => s.strand === 1)
  const rs = findBindingSites(t, circular, { name: 'r', sequence: r }, k).filter((s) => s.strand === -1)
  const out: PcrProduct[] = []
  for (const a of fs) {
    for (const b of rs) {
      const a0 = a.pos3 - 1
      const b0 = b.pos3 - 1
      // Footprints that overlap: the reverse primer's site starts at or before the forward primer's 3' base, no further back than the
      // reverse primer is long (on a circle: counted the short way round, so the origin does not matter). The reverse primer then
      // anneals to what the forward primer made, and the product is the forward primer followed by what the reverse primer adds
      // beyond it, provided the two agree where they overlap. On a circle this is the product the pair makes, not the one the long
      // way round (the reverse primer would have to wait for the forward primer's copy to come round once more).
      const overlap = (circular ? mod(a0 - b0, n) : a0 - b0) + 1
      if (overlap >= 1 && overlap <= reverseTop.length) {
        const there = circular ? circSlice(t, b0, overlap) : t.slice(b0, a0 + 1)
        if (reverseTop.slice(0, overlap) === there) {
          out.push({ sequence: f + reverseTop.slice(overlap), forward3: a0, reverse3: b0 })
          continue
        }
      }
      // on a line, footprints that overlap and do not agree (or overlap by more than the reverse primer is long) make no product
      if (!circular && b0 <= a0) continue
      const gap = circular ? mod(b0 - a0 - 1, n) : b0 - a0 - 1
      const between = circular ? circSlice(t, a0 + 1, gap) : t.slice(a0 + 1, b0)
      out.push({ sequence: f + between + revComp(r), forward3: a0, reverse3: b0 })
    }
  }
  return out
}

/**
 * The product a primer pair is designed to make among all it makes: the one where both primers match the template over the whole
 * of their annealing part (a side product comes from a partial 3' match somewhere else). With none of them matching in full, the
 * first product stands in.
 *
 * `within` is where the part lies on the template (the first base and the length), when that is known. Only a product whose two annealing parts
 * both lie inside it can be the one the primers were designed for: a copy of the part elsewhere on the template (a repeat, a part of a
 * mitogenome) gives primers that match in full at every copy, and the longest product among them is a pair taken from two different copies,
 * not the part (issues #243 and #240). Where no product lies inside it (a template that does not hold the part where it says), all products are looked at.
 */
export function intendedProduct(products: PcrProduct[], template: string, circular: boolean, forwardAnnealing: string, reverseAnnealing: string, within?: { start: number; length: number }): PcrProduct | null {
  if (!products.length) return null
  const t = template.toUpperCase()
  const n = t.length
  const at = (start: number, len: number): string | null => {
    if (circular) return circSlice(t, start, len)
    return start >= 0 && start + len <= n ? t.slice(start, start + len) : null
  }
  const fa = forwardAnnealing.toUpperCase()
  const ra = reverseAnnealing.toUpperCase()
  const lies = (start: number, len: number): boolean => (within ? (circular ? mod(start - within.start, n) : start - within.start) + len <= within.length && (circular || start >= within.start) : true)
  const inside = within ? products.filter((p) => lies(p.forward3 - fa.length + 1, fa.length) && lies(p.reverse3, ra.length)) : products
  const among = inside.length ? inside : products
  const full = among.filter((p) => at(p.forward3 - fa.length + 1, fa.length) === fa && at(p.reverse3, ra.length) === revComp(ra))
  return full.length ? full.reduce((a, b) => (b.sequence.length > a.sequence.length ? b : a)) : among[0]
}

// The upper-cased template with its circular wrap, kept for the last few templates: the planners ask siteCount
// about hundreds of candidate primers on the same template, and building this per call (a full copy of a 364 kb
// template each time) was 136 of 165 ms of a plan (performance review 04.11.2026).
type Hay = { seq: string; hay: string; counts?: Map<string, number> }
const hayCache = new Map<string, Map<string, Hay>>()
function preparedHay(template: string, circular: boolean, kk: number): Hay {
  let byOpts = hayCache.get(template)
  if (!byOpts) {
    if (hayCache.size >= 4) hayCache.delete(hayCache.keys().next().value as string)
    byOpts = new Map()
    hayCache.set(template, byOpts)
  }
  const key = (circular ? 'c' : 'l') + kk
  let hit = byOpts.get(key)
  if (!hit) {
    const seq = byOpts.values().next().value?.seq ?? template.toUpperCase()
    hit = { seq, hay: circular ? seq + seq.slice(0, Math.max(0, kk - 1)) : seq }
    byOpts.set(key, hit)
  }
  return hit
}

/** From this template length on, siteCount counts from a k-mer table. Exported for the test that compares both routes. */
export let KMER_TABLE_FROM = 20000
export function setKmerTableFrom(n: number) { KMER_TABLE_FROM = n }

/**
 * How many places on the template (both strands) the primer's 3'-anchored k-mer matches: 1 = unique. The count stops at `limit`
 * (the planners only ask "is it exactly one"), because a low-complexity template (a repeat, a poly-A stretch) holds thousands
 * of matches and listing them all took seconds per primer.
 */
export function siteCount(template: string, circular: boolean, primer: string, k: number, limit = Infinity): number {
  const p = primer.toUpperCase()
  const kk = Math.min(k, p.length)
  if (template.length === 0 || kk === 0 || /[^ACGT]/.test(p)) return 0
  const prep = preparedHay(template, circular, kk)
  const { seq, hay } = prep
  const t = p.slice(p.length - kk)
  const tRc = revComp(t)
  // A long template: count from a table of every k-mer's occurrences (built once per template and k), instead of two
  // full scans of the template per primer. Same answer: every occurrence on either strand, overlaps included, palindromes
  // twice, capped at `limit` (siteCount.test.ts compares both routes).
  if (seq.length >= KMER_TABLE_FROM) {
    if (!prep.counts) {
      const c = new Map<string, number>()
      for (let i = 0; i < seq.length && i + kk <= hay.length; i++) {
        const w = hay.slice(i, i + kk)
        c.set(w, (c.get(w) ?? 0) + 1)
      }
      prep.counts = c
    }
    return Math.min(limit, (prep.counts.get(t) ?? 0) + (prep.counts.get(tRc) ?? 0))
  }
  let n = 0
  for (const q of [t, tRc]) {
    for (let i = hay.indexOf(q); i !== -1 && i < seq.length; i = hay.indexOf(q, i + 1)) {
      if (++n >= limit) return n
    }
  }
  return n
}
