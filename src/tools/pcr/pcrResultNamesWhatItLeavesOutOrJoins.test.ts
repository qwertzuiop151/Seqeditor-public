// What the PCR result says where its table does not tell the whole story: primers that were not analysed because they are too short, products that are not drawn, and the product
// of two primers whose 3' ends overlap (the union of the two). Each is a line of the result panel; the sentences are made by pure rules (pcrWorkbench.ts) and printed by the panel.
// Expected sizes are worked out from where the primers are cut from the template, not read from the code under test.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { inSilicoPcr, MATCH_K_MIN, primerFloor, type PcrPrimer } from './inSilicoPcr'
import { crossedProductNotes, productsDrawnNote } from './pcrWorkbench'
import PcrResultPanel from './PcrResultPanel'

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
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A'] ?? 'N').join('')
const panel = (result: ReturnType<typeof inSilicoPcr>) => renderToStaticMarkup(createElement(PcrResultPanel, { result }))

describe('primers that are not analysed', () => {
  const t = dna(300, 11)
  const ok: PcrPrimer[] = [
    { name: 'oF', sequence: t.slice(20, 44) },
    { name: 'oR', sequence: comp(t.slice(200, 224)) },
  ]

  it('the floor is the shortest primer that is analysed: 10 nt, or the exact match where that is smaller', () => {
    expect(MATCH_K_MIN).toBe(10)
    expect(primerFloor(12)).toBe(10)
    expect(primerFloor(8)).toBe(8)
  })

  it('a primer under it is named in an amber line of its own, next to the line for primers with ambiguous bases (control: both lines are there together)', () => {
    const result = inSilicoPcr(t, true, [...ok, { name: 'oShort', sequence: t.slice(60, 68) }, { name: 'oShort2', sequence: t.slice(90, 97) }, { name: 'oAmbiguous', sequence: `${t.slice(100, 120)}N` }], { k: 12 })
    expect(result.shortPrimers).toEqual(['oShort', 'oShort2'])
    expect(result.degeneratePrimers).toEqual(['oAmbiguous'])
    const html = panel(result)
    expect(html).toContain('Not analysed (degenerate bases): oAmbiguous')
    expect(html).toMatch(/Not analysed \(shorter than (<!-- -->)?10(<!-- -->)? nt\): (<!-- -->)?oShort, oShort2/)
  })

  it('names the floor that applies: a smaller exact match lowers it', () => {
    const result = inSilicoPcr(t, true, [{ name: 'oTiny', sequence: t.slice(60, 66) }], { k: 8 })
    expect(result.shortPrimers).toEqual(['oTiny'])
    expect(panel(result)).toMatch(/shorter than (<!-- -->)?8(<!-- -->)? nt/)
  })

  it('has no such line where every primer is analysed', () => {
    expect(panel(inSilicoPcr(t, true, ok, { k: 12 }))).not.toContain('shorter than')
  })

  it('lists no more than eight names and says there are more', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `s${i}`, sequence: t.slice(10 + i * 11, 17 + i * 11) }))
    const html = panel(inSilicoPcr(t, true, many, { k: 12 }))
    expect(html).toMatch(/s0, s1, s2, s3, s4, s5, s6, s7, …/)
    expect(html).not.toContain('s8')
  })
})

describe('products that are not drawn', () => {
  it('are told by a line of the sentence that names how many of how many are drawn, and not at all where every product is drawn', () => {
    expect(productsDrawnNote(500, 40251)).toBe('The 500 shortest of 40,251 products are drawn.')
    expect(productsDrawnNote(500, 501)).toBe('The 500 shortest of 501 products are drawn.')
    expect(productsDrawnNote(3, 3)).toBeNull()
    expect(productsDrawnNote(0, 0)).toBeNull()
  })
})

describe('two primers whose 3′ ends overlap', () => {
  // forward t[0..40) and reverse revComp(t[20..60)) on a linear 60 bp template: each 3' end lies inside the other primer, and the product is the template itself (60 bp)
  const t = dna(60, 5)
  const crossedPair: PcrPrimer[] = [
    { name: 'oF', sequence: t.slice(0, 40) },
    { name: 'oR', sequence: comp(t.slice(20, 60)) },
  ]

  it('mark their product as the union of the two primers, and the line says so with the size', () => {
    const result = inSilicoPcr(t, false, crossedPair, { k: 12 })
    expect(result.amplicons.map((a) => [a.length, a.crossed])).toEqual([[60, true]])
    expect(panel(result)).toContain('The 3′ ends of oF and oR overlap; the product (60 bp) is the union of the two primers.')
  })

  it('are not said of primers that are apart: forward t[0..30) and reverse revComp(t[30..60)) make a product that is no union', () => {
    const apart: PcrPrimer[] = [
      { name: 'oF', sequence: t.slice(0, 30) },
      { name: 'oR', sequence: comp(t.slice(30, 60)) },
    ]
    const result = inSilicoPcr(t, false, apart, { k: 12 })
    expect(result.amplicons.map((a) => [a.length, a.crossed])).toEqual([[60, false]])
    expect(panel(result)).not.toContain('overlap')
  })

  it('on a circle say it of the short product only, not of the one that runs the long way round', () => {
    const c = dna(100, 6)
    const result = inSilicoPcr(c, true, [{ name: 'oF', sequence: c.slice(10, 50) }, { name: 'oR', sequence: comp(c.slice(30, 70)) }], { k: 12 })
    expect(result.amplicons.map((a) => [a.length, a.crossed])).toEqual([[60, true], [160, false]])
    const html = panel(result)
    expect(html).toContain('the product (60 bp) is the union')
    expect(html).not.toContain('(160 bp)')
  })

  it('are named once per pair and size, three at most, and the rest are counted', () => {
    const pair = (f: string, r: string, length: number, crossed = true) => ({ fwdPrimer: f, revPrimer: r, length, crossed })
    expect(crossedProductNotes([pair('a', 'b', 60), pair('a', 'b', 60), pair('c', 'd', 1200)])).toEqual([
      'The 3′ ends of a and b overlap; the product (60 bp) is the union of the two primers.',
      'The 3′ ends of c and d overlap; the product (1,200 bp) is the union of the two primers.',
    ])
    expect(crossedProductNotes([pair('a', 'b', 60, false)])).toEqual([])
    const five = [1, 2, 3, 4, 5].map((i) => pair(`f${i}`, `r${i}`, 50 + i))
    const notes = crossedProductNotes(five)
    expect(notes).toHaveLength(4)
    expect(notes[3]).toBe('2 more pairs with overlapping 3′ ends.')
    expect(crossedProductNotes([...five.slice(0, 4)])[3]).toBe('1 more pair with overlapping 3′ ends.')
  })
})
