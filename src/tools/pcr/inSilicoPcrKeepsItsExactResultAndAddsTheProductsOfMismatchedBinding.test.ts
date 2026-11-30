// The PCR with sites that have mismatches (inSilicoPcr with `maxMismatches`): what it ADDS and what it must leave as it was. The exact sites, the exact products and the counts per primer are
// compared with the PCR without the option on thousands of random reactions, and the exact search with a copy of the function as it was before the mismatch search existed (28.11.2026), so a
// change to the exact part cannot hide in the new code. The products with mismatches are worked out by hand from where the primers are cut from the template.
import { describe, expect, it } from 'vitest'
import { findBindingSites, inSilicoPcr, type BindingSite, type PcrPrimer } from './inSilicoPcr'
import { MAX_MISMATCHES, MAX_MISMATCH_PAIRS, MAX_MISMATCH_SITES } from './mismatchedBindingSites'
import { mulberry32 } from '../codon/rng'
import { basesFrom, dna, rc } from '../cloning/cloningTestSequences'
import { cleanBases, indicesOf, isPureAcgt, revComp } from '../../util/dna'

/** `findBindingSites` as it was on 28.11.2026, before the search with mismatches (nothing of it was changed since): the exact sites must stay what this gives. */
function exactSitesAsTheyWere(template: string, circular: boolean, primer: PcrPrimer, k = 12): BindingSite[] {
  const seq = cleanBases(template)
  const N = seq.length
  const p = cleanBases(primer.sequence)
  const kk = Math.min(k, p.length)
  if (N === 0 || kk === 0) return []
  if (!isPureAcgt(p)) return []
  const t = p.slice(p.length - kk)
  const tRc = revComp(t)
  const hay = circular ? seq + seq.slice(0, Math.max(0, kk - 1)) : seq
  const sites: BindingSite[] = []
  const seen = new Set<string>()
  const push = (pos3: number, strand: 1 | -1) => {
    const key = `${pos3}:${strand}`
    if (seen.has(key)) return
    seen.add(key)
    sites.push({ primer: primer.name, pos3, strand, primerLen: p.length })
  }
  for (const m of indicesOf(hay, t)) push(((m + kk - 1) % N) + 1, 1)
  for (const m of indicesOf(hay, tRc)) push((m % N) + 1, -1)
  sites.sort((a, b) => a.pos3 - b.pos3 || a.strand - b.strand)
  return sites
}

const otherThan = (b: string, pick = 0): string => 'ACGT'.replace(b, '')[pick % 3]
const changeFromEnd = (s: string, fromEnd: number, pick = 0): string => {
  const i = s.length - fromEnd
  return s.slice(0, i) + otherThan(s[i], pick) + s.slice(i + 1)
}
const fromEnds = (s: BindingSite) => (s.mismatches ?? []).map((m) => m.fromEnd)

describe('the exact part of a PCR is the same with and without the search for mismatches', () => {
  function reaction(seed: number) {
    const rnd = mulberry32(seed)
    const n = 60 + Math.floor(rnd() * 500)
    const circular = rnd() < 0.5
    const template = basesFrom(n, rnd)
    const primers: PcrPrimer[] = []
    const count = 1 + Math.floor(rnd() * 4)
    for (let i = 0; i < count; i++) {
      const L = 8 + Math.floor(rnd() * 28)
      const from = Math.floor(rnd() * (n - L))
      let seq = template.slice(from, from + L)
      for (let c = Math.floor(rnd() * 4); c > 0; c--) seq = changeFromEnd(seq, 1 + Math.floor(rnd() * L), Math.floor(rnd() * 3))
      if (rnd() < 0.5) seq = rc(seq)
      if (rnd() < 0.08) seq = `${seq.slice(0, -1)}N` // a primer with an ambiguity code: named, not searched
      primers.push({ name: `p${i}`, sequence: seq })
    }
    return { template, circular, primers, k: 10 + Math.floor(rnd() * 11), max: 1 + Math.floor(rnd() * 5) }
  }

  it('gives the same sites, products and counts on 2500 random reactions, and the mismatch part holds nothing the exact part holds', () => {
    let withMismatchProducts = 0
    for (let seed = 1; seed <= 2500; seed++) {
      const r = reaction(seed)
      const plain = inSilicoPcr(r.template, r.circular, r.primers, { k: r.k })
      const more = inSilicoPcr(r.template, r.circular, r.primers, { k: r.k, maxMismatches: r.max })
      expect(more.sites, `seed ${seed}`).toEqual(plain.sites)
      expect(more.amplicons, `seed ${seed}`).toEqual(plain.amplicons)
      expect(more.siteCountByPrimer).toEqual(plain.siteCountByPrimer)
      expect(more.multiSitePrimers).toEqual(plain.multiSitePrimers)
      expect(more.degeneratePrimers).toEqual(plain.degeneratePrimers)
      expect(more.shortPrimers).toEqual(plain.shortPrimers)
      expect([more.k, more.circular, more.templateLen]).toEqual([plain.k, plain.circular, plain.templateLen])
      // no exact site and no exact pair among the additions
      expect(more.mismatchSites.every((s) => (s.mismatches?.length ?? 0) >= 1)).toBe(true)
      expect(more.mismatchAmplicons.every((a) => a.fwdSite.mismatches || a.revSite.mismatches)).toBe(true)
      if (more.mismatchAmplicons.length) withMismatchProducts++
      // and the exact sites are those of the exact search as it was (for the primers the PCR analyses: not the ones it names as too short or ambiguous)
      for (const p of r.primers.filter((q) => !more.shortPrimers.includes(q.name) && !more.degeneratePrimers.includes(q.name))) {
        const was = exactSitesAsTheyWere(r.template, r.circular, p, r.k)
        expect(more.sites.filter((s) => s.primer === p.name), `seed ${seed} ${p.name}`).toEqual(was)
      }
    }
    expect(withMismatchProducts).toBeGreaterThan(150) // the reactions are not vacuous: the search found products of its own in many of them
  })

  it('the exact search is the one of before: findBindingSites gives what its earlier copy gives on 3000 random primers and templates', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const r = reaction(seed + 70000)
      for (const p of r.primers) expect(findBindingSites(r.template, r.circular, p, r.k), `seed ${seed}`).toEqual(exactSitesAsTheyWere(r.template, r.circular, p, r.k))
    }
  })

  it('without the option (or with 0) there is nothing of it in the result: no site, no product, and the option that was searched says 0', () => {
    const r = reaction(5)
    for (const opts of [{ k: r.k }, { k: r.k, maxMismatches: 0 }]) {
      const res = inSilicoPcr(r.template, r.circular, r.primers, opts)
      expect([res.maxMismatches, res.mismatchSites, res.mismatchAmplicons, res.mismatchSitesNotListed, res.mismatchPairsNotListed]).toEqual([0, [], [], [], 0])
    }
  })

  it('takes the number of mismatches as a whole number from 0 to 5', () => {
    const r = reaction(6)
    const searched = (max: number | undefined) => inSilicoPcr(r.template, r.circular, r.primers, { k: 12, maxMismatches: max }).maxMismatches
    expect(MAX_MISMATCHES).toBe(5)
    expect([searched(9), searched(2.7), searched(-3), searched(Number.NaN), searched(undefined), searched(3)]).toEqual([5, 2, 0, 0, 0, 3])
  })
})

describe('the products of a primer that binds with mismatches', () => {
  // A template of 3000 bp, a forward primer cut from it (24 nt, 3' base at 124) and a reverse one over 1500..1523 (3' base at position 1501): the exact product is 24 + 24 - 1 + (1501 - 124) = 1424 bp.
  const T = dna(3000, 7)
  const fwdPrimer: PcrPrimer = { name: 'oF', sequence: T.slice(100, 124) }
  const revExact = rc(T.slice(1500, 1524))

  it('lists the product of a reverse primer whose base 7 from the 3\' end does not pair, with that mismatch, and not among the exact products', () => {
    const revMismatch: PcrPrimer = { name: 'oR', sequence: changeFromEnd(revExact, 7) }
    const res = inSilicoPcr(T, true, [fwdPrimer, revMismatch], { k: 12, maxMismatches: 2 })
    expect(res.amplicons).toEqual([]) // the reverse primer has no exact site: no exact product
    expect(res.mismatchAmplicons).toHaveLength(1)
    const [a] = res.mismatchAmplicons
    expect([a.fwdPrimer, a.revPrimer, a.length, a.crossed]).toEqual(['oF', 'oR', 1424, false])
    expect(a.fwdSite.mismatches).toBeUndefined() // the forward primer pairs exactly
    expect([a.revSite.pos3, a.revSite.strand, fromEnds(a.revSite)]).toEqual([1501, -1, [7]])
    expect(res.mismatchSites.map((s) => [s.primer, s.pos3, s.strand, fromEnds(s)])).toEqual([['oR', 1501, -1, [7]]])
    expect(res.sites.map((s) => [s.primer, s.pos3, s.strand])).toEqual([['oF', 124, 1]])
  })

  it('lists the product of two primers that both bind with mismatches, with the mismatches of each', () => {
    const f = changeFromEnd(fwdPrimer.sequence, 3)
    const r = changeFromEnd(changeFromEnd(revExact, 6), 9)
    const res = inSilicoPcr(T, true, [{ name: 'oF', sequence: f }, { name: 'oR', sequence: r }], { k: 12, maxMismatches: 3 })
    expect(res.amplicons).toEqual([])
    const lengths = res.mismatchAmplicons.map((a) => a.length)
    expect(lengths).toContain(1424)
    const intended = res.mismatchAmplicons.find((a) => a.length === 1424)!
    expect([fromEnds(intended.fwdSite), fromEnds(intended.revSite)]).toEqual([[3], [6, 9]])
  })

  it('keeps an exact product where both primers pair exactly, and adds the products of a second site with a mismatch, round the origin as on a circle', () => {
    // a decoy of the forward primer's last 14 bases with one base changed (base 5 from the 3' end), planted at 2000..2013: a forward site with one mismatch, 3' base at 2014
    const decoy = changeFromEnd(fwdPrimer.sequence.slice(-14), 5)
    const withDecoy = T.slice(0, 2000) + decoy + T.slice(2014)
    const primers = [fwdPrimer, { name: 'oR', sequence: revExact }]
    const res = inSilicoPcr(withDecoy, true, primers, { k: 12, maxMismatches: 2 })
    expect(res.amplicons.map((a) => a.length)).toEqual([1424]) // the exact product: as without the option
    expect(res.mismatchSites.map((s) => [s.primer, s.pos3, s.strand, fromEnds(s)])).toEqual([['oF', 2014, 1, [5]]])
    // the product of the second site runs round the origin to the reverse primer: 24 + 24 - 1 + (3000 - (2014 - 1501)) = 2534 bp
    expect(res.mismatchAmplicons.map((a) => [a.length, a.fwdSite.pos3, a.revSite.pos3])).toEqual([[2534, 2014, 1501]])
    // on a line the reverse site lies upstream of that forward site: no product
    expect(inSilicoPcr(withDecoy, false, primers, { k: 12, maxMismatches: 2 }).mismatchAmplicons).toEqual([])
  })

  it('lists no product for a pair of sites that do not face each other', () => {
    const two: PcrPrimer[] = [{ name: 'oF', sequence: changeFromEnd(fwdPrimer.sequence, 7) }, { name: 'oF2', sequence: changeFromEnd(T.slice(700, 724), 8) }]
    const res = inSilicoPcr(T, true, two, { k: 12, maxMismatches: 2 })
    expect(res.mismatchSites.length).toBeGreaterThanOrEqual(2)
    expect(res.mismatchAmplicons).toEqual([])
  })
})

describe('what a reaction does not list, said in its result', () => {
  it('names a primer with more than the limit of sites with mismatches, with how many it has, and lists none of its sites; its exact sites stay', () => {
    // 600 copies of the primer's last 14 bases with one base changed, five random bases between them: 600 forward sites with one mismatch
    const primer = 'GATCCTGAAGCTTAGGCATCACGTA'
    const copy = changeFromEnd(primer.slice(-14), 5)
    const spacer = dna(5, 3)
    const template = (copy + spacer).repeat(MAX_MISMATCH_SITES + 100) + primer // and one exact site at the end
    const res = inSilicoPcr(template, false, [{ name: 'oMany', sequence: primer }], { k: 12, maxMismatches: 1 })
    expect(res.sites.map((s) => s.pos3)).toEqual([template.length]) // the exact site
    expect(res.mismatchSites).toEqual([])
    expect(res.mismatchSitesNotListed).toHaveLength(1)
    expect(res.mismatchSitesNotListed[0].primer).toBe('oMany')
    expect(res.mismatchSitesNotListed[0].sites).toBeGreaterThanOrEqual(MAX_MISMATCH_SITES + 100) // the 600 copies, and what else the repeats offer
  })

  it('counts the pairs of sites when they are more than the limit and lists no product with mismatches, but lists the sites', () => {
    // 330 forward and 330 reverse sites with one mismatch each: 108,900 pairs, above the 100,000 that are paired
    const f = 'GATCCTGAAGCTTAGGCATCACGTA'
    const r = 'TTGACCTAGGTCAAGTTCCGATCGA'
    const half = 330
    const fCopy = changeFromEnd(f.slice(-14), 5)
    const rCopy = rc(changeFromEnd(r.slice(-14), 5))
    const sp = dna(5, 4)
    const template = (fCopy + sp).repeat(half) + (rCopy + sp).repeat(half)
    const res = inSilicoPcr(template, true, [{ name: 'oF', sequence: f }, { name: 'oR', sequence: r }], { k: 12, maxMismatches: 1 })
    const forward = res.mismatchSites.filter((s) => s.strand === 1).length
    const reverse = res.mismatchSites.filter((s) => s.strand === -1).length
    expect(forward).toBeGreaterThanOrEqual(half)
    expect(reverse).toBeGreaterThanOrEqual(half)
    expect(half * half).toBeGreaterThan(MAX_MISMATCH_PAIRS)
    expect(res.mismatchPairsNotListed).toBe(forward * reverse) // no exact site: every pair has a site with mismatches
    expect(res.mismatchAmplicons).toEqual([])
    expect(res.mismatchSitesNotListed).toEqual([])
  })
})

describe('a large template', () => {
  it('searches a 364 kb circle for two primers with 5 mismatches in a time a window can afford (the measured time is in dev/pcr-mismatch/, here only a generous bound)', () => {
    const big = dna(364000, 21)
    const pair: PcrPrimer[] = [{ name: 'oF', sequence: big.slice(1000, 1024) }, { name: 'oR', sequence: rc(big.slice(2500, 2524)) }]
    const t0 = performance.now()
    const res = inSilicoPcr(big, true, pair, { k: 12, maxMismatches: MAX_MISMATCHES })
    const ms = performance.now() - t0
    expect(res.amplicons.map((a) => a.length)).toEqual([1524])
    expect(res.mismatchSites.length).toBeGreaterThan(0)
    expect(ms).toBeLessThan(3000)
  })
})
