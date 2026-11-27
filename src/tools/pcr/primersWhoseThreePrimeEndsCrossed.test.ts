// Primers whose 3' ends have CROSSED make a product (review finding pcr2-05). Each 3' end lies inside the other primer's footprint, so each primer anneals to the extension product of the other
// as well as to the template, and the product runs from the forward primer's 5' end to the reverse primer's 5' end: the union of the two. The PCR window called that "No product: no convergent
// primer pair" on a linear template and, on a circular one, listed only the product that runs the long way round, while Custom cloning's own simulator (cloning/pcrSim.ts) makes it, and
// a Gibson plan for a 78 bp part relies on it (the plan's amplicon is 121 bp, shorter than its two annealing parts together).
// The expected sizes are written down from the positions of the pieces, or built as the sequence of the product (forward primer, then what the reverse primer adds), not taken from the code.
import { describe, expect, it } from 'vitest'
import { crossedAmpliconLength, inSilicoPcr } from './inSilicoPcr'
import { findRegionPrimerPairs } from './primersForRegion'

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const dna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c] ?? 'N').join('')
const lengths = (r: ReturnType<typeof inSilicoPcr>) => r.amplicons.map((a) => a.length)

describe('the shape of the finding: forward t[0..40) and reverse revComp(t[20..60)) on a linear 60 bp template', () => {
  const t = dna(60, 5)
  const primers = [
    { name: 'f', sequence: t.slice(0, 40) },
    { name: 'r', sequence: comp(t.slice(20, 60)) },
  ]

  it('make the 60 bp product that is the template itself', () => {
    const r = inSilicoPcr(t, false, primers, { k: 12 })
    expect(r.sites.map((s) => `${s.primer}@${s.pos3}${s.strand === 1 ? 'f' : 'r'}`)).toEqual(['f@40f', 'r@21r'])
    expect(lengths(r)).toEqual([60])
  })

  it('the product built from the two primers is the template: the forward primer, then what the reverse primer adds beyond it', () => {
    const overlap = 40 - 20 // positions 20..39 are in both
    const product = primers[0].sequence + comp(primers[1].sequence).slice(overlap)
    expect(product).toBe(t)
    expect(lengths(inSilicoPcr(t, false, primers, { k: 12 }))).toEqual([product.length])
  })

  it('make the same product on the circular template, in addition to the one that runs the long way round', () => {
    const c = dna(100, 6)
    const prim = [
      { name: 'f', sequence: c.slice(10, 50) },
      { name: 'r', sequence: comp(c.slice(30, 70)) },
    ]
    // the short product: bases 10..69 = 60; the long one from the forward primer's 5' end (position 11) round the origin to the reverse primer's 5' end (position 70): 90 + 70 = 160
    expect(lengths(inSilicoPcr(c, true, prim, { k: 12 }))).toEqual([60, 160])
    // on the linear template only the short one exists
    expect(lengths(inSilicoPcr(c, false, prim, { k: 12 }))).toEqual([60])
  })

  it('are limited by maxProductLen like every product', () => {
    expect(lengths(inSilicoPcr(t, false, primers, { k: 12, maxProductLen: 59 }))).toEqual([])
    expect(lengths(inSilicoPcr(t, false, primers, { k: 12, maxProductLen: 60 }))).toEqual([60])
  })
})

describe('5′ tails are part of the product', () => {
  const t = dna(100, 8)
  const tailF = 'GGATCCGGATCC' // 12 nt that are not template
  const tailR = 'CTCGAGCTCGAG'
  const f = tailF + t.slice(10, 50) // 3' base at 50
  const r = tailR + comp(t.slice(30, 70)) // 3' base at 31
  it('make the union of the two primers: tail, template 10..70, tail', () => {
    // built as the product: forward primer, then the reverse primer's top strand beyond the 20 positions both cover (31..50)
    const product = f + comp(r).slice(20)
    expect(product).toBe(tailF + t.slice(10, 70) + comp(tailR))
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([product.length])
  })
})

describe('where there is no product', () => {
  it('fully complementary primers only anneal to each other (a duplex of the two: nothing is synthesized, so nothing is amplified)', () => {
    // the site-directed mutagenesis shape of the lab's real pair oJF990 / oJF989: one primer is the reverse complement of the other
    const t = dna(300, 12)
    const f = t.slice(100, 125)
    const r = comp(f)
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([])
    expect(lengths(inSilicoPcr(t, true, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([300 + 25]) // only the whole circle, the long way round: from the forward primer's 5' end (101) over the origin to the reverse primer's 5' end (125) one lap on: 200 + 125
  })

  it('a primer that lies inside the other and ends where its 3′ end ends: the longer one cannot be extended over the shorter, so the strands are not both made', () => {
    const t = dna(300, 13)
    const f = t.slice(100, 130) // 3' base at 130
    const r = comp(t.slice(105, 130)) // its 5' end is the forward primer's 3' base
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([])
  })

  it('but one base of extension on each strand is enough', () => {
    const t = dna(300, 14)
    const f = t.slice(100, 130) // 3' base at 130
    const r = comp(t.slice(101, 131)) // reaches one base beyond the forward 3' end, and begins one base inside the forward primer
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([31]) // 100..130
  })

  it('a 3′ end outside the other primer: the extensions run apart', () => {
    const t = dna(100, 9)
    const f = t.slice(0, 20) // 3' base at 20
    const rr = comp(t.slice(2, 18)) // 16 nt, 3' base at 3, its 5' end at 18: the forward 3' end (20) lies behind it
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: rr }], { k: 12 }))).toEqual([])
    expect(crossedAmpliconLength(20, 3, f, rr, 12, 100, false)).toBeNull()
  })

  it('a tail over the overlap that disagrees with the other primer: the reverse primer cannot anneal to the forward primer\'s product', () => {
    const t = dna(100, 10)
    const tail = 'GGATCCGGATCCGGATCCGGATCCGGATCC' // 30 nt
    const f = tail + t.slice(40, 52) // 3' base at 52, anneals over 12 nt only: the tail covers 11..40
    const r = comp(t.slice(30, 70)) // 3' base at 31; its first 12 bases (31..42) lie on the forward primer's tail
    // sanity: the tail does not happen to equal the template at 31..40, which would make the primers agree
    expect(tail.slice(-10)).not.toBe(t.slice(30, 40))
    expect(lengths(inSilicoPcr(t, false, [{ name: 'f', sequence: f }, { name: 'r', sequence: r }], { k: 12 }))).toEqual([])
  })

  it('the downstream pair of the usual PCR is untouched: no crossed product beside it', () => {
    const t = dna(300, 11)
    const prim = [
      { name: 'f', sequence: t.slice(20, 45) },
      { name: 'r', sequence: comp(t.slice(250, 275)) },
    ]
    expect(lengths(inSilicoPcr(t, false, prim, { k: 12 }))).toEqual([255]) // 20..274
    expect(lengths(inSilicoPcr(t, true, prim, { k: 12 }))).toEqual([255]) // d = 45 - 251 mod 300 is far beyond the primers
  })
})

describe('against the positions of planted pieces', () => {
  // Every primer is an exact piece of the template at a PLANTED place; the products of a forward and a reverse piece are written down from the positions alone:
  // downstream when the reverse piece starts at or after the forward piece's last base, crossed when each piece's 3' base lies inside the other piece; the product
  // is the stretch from the forward piece's first base to the reverse piece's last base.
  for (const circular of [false, true]) {
    it(`agrees on 80 random ${circular ? 'circular' : 'linear'} templates`, () => {
      const rnd = mulberry(circular ? 11 : 12)
      let skipped = 0
      for (let round = 0; round < 80; round++) {
        const N = 300 + Math.floor(rnd() * 200)
        const t = dna(N, 500 + round + (circular ? 0 : 9000))
        const fl = 14 + Math.floor(rnd() * 20)
        const rl = 14 + Math.floor(rnd() * 20)
        const fs = Math.floor(rnd() * (N - fl))
        // half of the rounds put the reverse piece close to the forward one, so that the 3' ends cross
        const rs = rnd() < 0.5 ? Math.max(0, Math.min(N - rl, fs + Math.floor(rnd() * fl) - 3)) : Math.floor(rnd() * (N - rl))
        const f = { name: 'f', sequence: t.slice(fs, fs + fl) }
        const r = { name: 'r', sequence: comp(t.slice(rs, rs + rl)) }
        const expected: number[] = []
        const unionLength = rs + rl - fs // from the forward piece's first base to the reverse piece's last base
        if (rs + 1 >= fs + fl) expected.push(unionLength) // downstream (rs + 1 = the reverse 3' base; fs + fl = the forward 3' base, both 1-based)
        else if (rs > fs && fs + fl < rs + rl) expected.push(unionLength) // crossed: each piece reaches beyond the other's 3' base, so that each primer has bases to extend over
        if (circular && rs + 1 < fs + fl) expected.push(fl + rl - 1 + (N - (fs + fl - (rs + 1)))) // the long way round (crossed pieces: the reverse site lies behind the forward one)
        const result = inSilicoPcr(t, circular, [f, r], { k: 12 })
        // a 3' end that is its own reverse complement (1 in 4096 twelve-mers) or a chance repeat binds a second time: that is a different reaction than the one written down here
        if (result.sites.length !== 2) {
          skipped++
          continue
        }
        expect(lengths(result), `round ${round}: forward ${fs}..${fs + fl - 1}, reverse ${rs}..${rs + rl - 1} of ${N}`).toEqual(expected.sort((x, y) => x - y))
      }
      expect(skipped).toBeLessThan(8)
    })
  }
})

describe('the pair search for a region still lists pairs by their downstream product', () => {
  // The Suggested view lists the pairs whose product CONTAINS the selected region (findRegionPrimerPairs, ranked by ampliconLength). Primers whose 3' ends crossed are the PCR check's
  // business; a pair is not offered for a region only because the two primers make each other's product.
  it('does not list a linear pair of crossed primers', () => {
    const t = dna(60, 5)
    const oligos = [
      { name: 'f', sequence: t.slice(0, 40) },
      { name: 'r', sequence: comp(t.slice(20, 60)) },
    ]
    expect(findRegionPrimerPairs(t, false, oligos, { start: 10, end: 50 }, { mode: 'full', maxProduct: 1000 }).pairs).toHaveLength(0)
  })
})
