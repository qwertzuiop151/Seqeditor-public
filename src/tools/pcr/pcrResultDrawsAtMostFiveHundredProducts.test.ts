// The result of a PCR draws a bounded number of products, as gel lanes and as table rows (review finding pcr1-06): 400 primers that bind make some 40,000 products, every
// forward site paired with every reverse site, and each was drawn twice in one synchronous render (23 MB of markup, a gel 3.8 million px wide). The SHORTEST products are
// drawn (a short product is what out-competes the intended one); nothing is dropped from the result, and the heading counts them all.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { inSilicoPcr, type Amplicon, type PcrResult } from './inSilicoPcr'
import { MAX_PRODUCTS_DRAWN, productsDrawn } from './pcrWorkbench'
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
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A'] ?? 'N').join('')

/** 400 primers that all bind an 8.7 kb circle: half forward, half reverse, each 22 nt cut from a distinct place. */
function fourHundredBindingPrimers() {
  const rnd = mulberry(99)
  const T = Array.from({ length: 8700 }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('')
  const used = new Set<number>()
  const primers = []
  for (let i = 0; i < 400; i++) {
    let p: number
    do p = Math.floor(rnd() * (T.length - 30)) + 5
    while (used.has(p) || [...Array(25).keys()].some((d) => used.has(p + d - 12)))
    used.add(p)
    primers.push(i % 2 === 0 ? { name: `oF${i}`, sequence: T.slice(p, p + 22) } : { name: `oR${i}`, sequence: comp(T.slice(p, p + 22)) })
  }
  return { T, primers }
}

const rowsOf = (html: string) => {
  const table = html.slice(html.indexOf('Size (bp)'), html.indexOf('3′ positions'))
  return (table.match(/<tr>/g) ?? []).length - 1 // minus the header row
}
/** The lanes of the gel in the order they are drawn: the size of the band and the label of the lane (the 14 bands of the ladder are not lanes). */
const gelLanes = (html: string) => [...html.matchAll(/<g><rect[^>]*width="60"[^>]*><title>(\d+) bp<\/title><\/rect><text[^>]*><title>([^<]*)<\/title>/g)].map((m) => ({ band: Number(m[1]), label: m[2] }))
const lanesOf = (html: string) => gelLanes(html).length
const labelOf = (a: Amplicon) => `${a.fwdPrimer} + ${a.revPrimer}`

describe('productsDrawn', () => {
  const make = (n: number): Amplicon[] => Array.from({ length: n }, (_, i) => ({ fwdPrimer: 'f', revPrimer: 'r', fwdSite: {} as never, revSite: {} as never, length: 10000 - i, crossed: false }))

  it('the cap is 500; up to it every product is drawn, and over it the shortest ones, shortest first', () => {
    expect(MAX_PRODUCTS_DRAWN).toBe(500)
    expect(productsDrawn(make(500)).drawn).toHaveLength(500)
    const over = productsDrawn(make(501))
    expect(over.total).toBe(501)
    expect(over.drawn).toHaveLength(500)
    expect(over.drawn[0].length).toBe(10000 - 500) // the shortest of the 501
    expect(over.drawn.every((a, i) => i === 0 || over.drawn[i - 1].length <= a.length)).toBe(true)
  })

  it('leaves the list it is given as it is', () => {
    const list = make(600)
    const before = list.map((a) => a.length)
    productsDrawn(list)
    expect(list.map((a) => a.length)).toEqual(before)
  })
})

describe('the result panel', () => {
  it('draws a small result in full: a lane and a row per product, and no line about products that are not drawn', () => {
    const { T, primers } = fourHundredBindingPrimers()
    const small = inSilicoPcr(T, true, primers.slice(0, 6), { k: 12 })
    expect(small.amplicons.length).toBeGreaterThan(0)
    const html = renderToStaticMarkup(createElement(PcrResultPanel, { result: small }))
    expect(rowsOf(html)).toBe(small.amplicons.length)
    expect(lanesOf(html)).toBe(small.amplicons.length)
    // the gel draws each product at its own size under its own pair (review finding pcrt-08: it was only counted), smallest first
    expect(gelLanes(html)).toEqual(small.amplicons.map((a) => ({ band: a.length, label: labelOf(a) })))
    expect(html).not.toMatch(/products are drawn/)
  })

  it('draws 500 lanes and 500 rows for 400 binding primers (some 40,000 products), counts them all in the heading and says in a line under it how many are drawn', () => {
    const { T, primers } = fourHundredBindingPrimers()
    const result: PcrResult = inSilicoPcr(T, true, primers, { k: 12 })
    expect(result.amplicons.length).toBeGreaterThan(10000)
    const html = renderToStaticMarkup(createElement(PcrResultPanel, { result }))
    expect(rowsOf(html)).toBe(500)
    expect(lanesOf(html)).toBe(500)
    expect(html).toContain(`Products (${result.amplicons.length})`)
    expect(html).toMatch(new RegExp(`<div[^>]*>The 500 shortest of ${result.amplicons.length.toLocaleString('en-US')} products are drawn\\.</div>`))
    expect(html).not.toMatch(/title="The 500 shortest/) // a line, not a tooltip
    // the rows are the SHORTEST 500, largest of them first
    const sizes = [...html.slice(html.indexOf('Size (bp)'), html.indexOf('3′ positions')).matchAll(/<td[^>]*>(\d+)<\/td>/g)].map((m) => Number(m[1]))
    const shortest = result.amplicons.map((a) => a.length).sort((a, b) => a - b).slice(0, 500)
    expect(sizes).toEqual([...shortest].reverse())
    // and the lanes of the gel are the same 500 products: each band at its size, smallest first, under the pair that makes it
    expect(gelLanes(html).map((l) => l.band)).toEqual(shortest)
    expect(gelLanes(html).map((l) => l.label)).toEqual(result.amplicons.slice(0, 500).map(labelOf))
    // the result itself holds every product: on a circle every forward site pairs with every reverse site (and the pairs whose 3' ends crossed add a few)
    const forward = result.sites.filter((s) => s.strand === 1).length
    const reverse = result.sites.filter((s) => s.strand === -1).length
    expect(result.amplicons.length).toBeGreaterThanOrEqual(forward * reverse)
  })
})
