// The result of a PCR (PcrResultPanel) where a primer binds with mismatches: the products and the sites with mismatches in a section of their own under the exact ones, each LABELLED with its
// mismatches (how many, and which bases counted from the 3' end), the gel with a lane for each product of both sections, the lines for what the search left out because of its limits, and no word
// that judges. Where no site has mismatches the panel prints what it printed before. The sizes and places are worked out from where the primers are cut from the template.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { inSilicoPcr, type Amplicon, type PcrPrimer, type PcrResult } from './inSilicoPcr'
import { MAX_MISMATCH_PAIRS, MAX_MISMATCH_SITES } from './mismatchedBindingSites'
import { MAX_PRODUCTS_DRAWN, mismatchBases, mismatchNotListedLines, mismatchPlaces, productMismatchLines } from './pcrWorkbench'
import PcrResultPanel from './PcrResultPanel'
import { dna, rc } from '../cloning/cloningTestSequences'

const panel = (result: PcrResult) => renderToStaticMarkup(createElement(PcrResultPanel, { result }))
const printed = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
/** The lanes of the gel in the order they are drawn: the size of the band and the label of the lane (the ladder is not a lane). */
const gelSizes = (html: string) => [...html.matchAll(/<g><rect[^>]*width="60"[^>]*><title>(\d+) bp<\/title><\/rect><text[^>]*><title>([^<]*)<\/title>/g)].map((m) => ({ band: Number(m[1]), label: m[2] }))
/** The rows of the table that follows `after` in the page and starts at the header `first`, as the text of their cells. */
function tableRowsAfter(html: string, after: string, first: string): string[][] {
  const from = html.indexOf(after)
  if (from < 0) return []
  const at = html.indexOf(`>${first}</th>`, from)
  if (at < 0) return []
  const table = html.slice(at, html.indexOf('</table>', at))
  // a tooltip of two mismatches has a line break in it, which `.` does not match: [\s\S]
  return [...table.matchAll(/<tr>((?:<td[^>]*>[\s\S]*?<\/td>)+)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, '')))
}
const otherThan = (b: string, pick = 0): string => 'ACGT'.replace(b, '')[pick % 3]
const changeFromEnd = (s: string, fromEnd: number, pick = 0): string => {
  const i = s.length - fromEnd
  return s.slice(0, i) + otherThan(s[i], pick) + s.slice(i + 1)
}

// A forward primer (24 nt, 3' base at 124) and a reverse primer over 1500..1523 (3' base at 1501), 1424 bp apart on a 3000 bp circle.
const T = dna(3000, 7)
const F: PcrPrimer = { name: 'oF', sequence: T.slice(100, 124) }
const revExact = rc(T.slice(1500, 1524))

describe('a product of a primer that binds with a mismatch', () => {
  const R: PcrPrimer = { name: 'oR', sequence: changeFromEnd(revExact, 7) }
  const result = inSilicoPcr(T, true, [F, R], { k: 12, maxMismatches: 2 })
  const html = panel(result)

  it('is listed under its own heading with the primer pair and what is mismatched: how many, and which base counted from the 3\' end', () => {
    expect(printed(html)).toContain('Products with mismatches (1)')
    expect(tableRowsAfter(html, 'Products with mismatches', 'Size (bp)')).toEqual([['1424', 'oF + oR', 'oR: 1 mismatch at base 7 from the 3′ end']])
    // the exact products stay where they were: this pair has none, and the heading of the exact products says so as it did
    expect(html).toContain('No product: no convergent primer pair.')
  })

  it('has its site in a table of its own with the 3\' position, the strand and the mismatch, and the bases that face each other as the tooltip', () => {
    expect(printed(html)).toContain('Binding sites with mismatches (1)')
    expect(tableRowsAfter(html, 'Binding sites with mismatches', 'Primer')).toEqual([['oR', '1501 (rev)', '1 mismatch at base 7 from the 3′ end']])
    const [site] = result.mismatchSites
    // the primer's base 7 from the 3' end and the top-strand base it faces (a reverse primer faces the top strand)
    const primerBase = R.sequence[R.sequence.length - 7]
    const faced = T[1500 + 6]
    expect(site.mismatches).toEqual([{ fromEnd: 7, primerBase, templateBase: faced }])
    expect(html).toContain(`title="Base 7 from the 3′ end: primer ${primerBase}, template ${faced}"`)
  })

  it('is a lane of the gel at its size under its pair, as every product is', () => {
    expect(gelSizes(html)).toEqual([{ band: 1424, label: 'oF + oR' }])
  })

  it('is shown in the same way for two primers that both bind with mismatches: one line for each, under the cell of the product', () => {
    const both = inSilicoPcr(T, true, [{ name: 'oF', sequence: changeFromEnd(F.sequence, 3) }, { name: 'oR', sequence: changeFromEnd(changeFromEnd(revExact, 6), 9) }], { k: 12, maxMismatches: 3 })
    const row = tableRowsAfter(panel(both), 'Products with mismatches', 'Size (bp)').find((r) => r[0] === '1424')!
    expect(row[1]).toBe('oF + oR')
    expect(row[2]).toBe('oF: 1 mismatch at base 3 from the 3′ endoR: 2 mismatches at bases 6 and 9 from the 3′ end') // two divs: the tags are stripped
  })
})

describe('what stays as it was', () => {
  it('a result without sites that have mismatches prints exactly what the same result prints without the search: no section, no heading, no line', () => {
    const pair = [F, { name: 'oR', sequence: revExact }]
    // a 3000 bp template of a seed with no site with up to 1 mismatch for these two primers except what they pair with exactly
    const plain = inSilicoPcr(T, true, pair, { k: 12 })
    const searched = inSilicoPcr(T, true, pair, { k: 12, maxMismatches: 1 })
    expect(searched.mismatchSites).toEqual([])
    expect(panel(searched)).toBe(panel(plain))
  })

  it('names no product off-target, intended or dominant and says nothing that judges, in any of the states of the sections', () => {
    const judging = /off-target|intended|dominat|spurious|artefact|artifact|non-?specific|unlikely|likely|false|wrong|problem|bad|good|risk|warning/i
    const states: PcrResult[] = [
      inSilicoPcr(T, true, [F, { name: 'oR', sequence: changeFromEnd(revExact, 7) }], { k: 12, maxMismatches: 2 }),
      inSilicoPcr(T, true, [F, { name: 'oR', sequence: changeFromEnd(changeFromEnd(revExact, 6), 9) }], { k: 12, maxMismatches: 3 }),
      inSilicoPcr(T, true, [F, { name: 'oR', sequence: revExact }], { k: 12, maxMismatches: 5 }),
    ]
    for (const [i, r] of states.entries()) {
      const text = printed(panel(r))
      expect(text.length, `state ${i}`).toBeGreaterThan(60)
      expect(text, `state ${i}`).not.toMatch(judging)
    }
  })
})

describe('what the search leaves out because of its limits is said, with the names', () => {
  it('names a primer with too many sites with mismatches, with how many it has, and the line is printed above the gel and the tables', () => {
    const primer = 'GATCCTGAAGCTTAGGCATCACGTA'
    const copy = changeFromEnd(primer.slice(-14), 5)
    const template = (copy + dna(5, 3)).repeat(MAX_MISMATCH_SITES + 100) + primer
    const result = inSilicoPcr(template, false, [{ name: 'oMany', sequence: primer }], { k: 12, maxMismatches: 1 })
    const [left] = result.mismatchSitesNotListed
    expect(mismatchNotListedLines(result)).toEqual([`Not listed (too many sites with mismatches): oMany (${left.sites.toLocaleString('en-US')})`])
    const text = printed(panel(result))
    expect(text).toContain(`Not listed (too many sites with mismatches): oMany (${left.sites.toLocaleString('en-US')})`)
    expect(text).not.toContain('Binding sites with mismatches') // none of its sites is listed
  })

  it('counts the pairs of sites when there are too many to make products, lists the sites, and lists no product with mismatches', () => {
    const f = 'GATCCTGAAGCTTAGGCATCACGTA'
    const r = 'TTGACCTAGGTCAAGTTCCGATCGA'
    const half = 330
    const template = (changeFromEnd(f.slice(-14), 5) + dna(5, 4)).repeat(half) + (rc(changeFromEnd(r.slice(-14), 5)) + dna(5, 4)).repeat(half)
    const result = inSilicoPcr(template, true, [{ name: 'oF', sequence: f }, { name: 'oR', sequence: r }], { k: 12, maxMismatches: 1 })
    expect(half * half).toBeGreaterThan(MAX_MISMATCH_PAIRS)
    const text = printed(panel(result))
    expect(text).toContain(`Products with mismatches not listed (too many pairs of sites: ${result.mismatchPairsNotListed.toLocaleString('en-US')})`)
    expect(text).toContain(`Binding sites with mismatches (${result.mismatchSites.length})`)
    expect(text).not.toContain('Products with mismatches (')
  })

  it('draws at most 500 products with mismatches, the shortest, says so under their heading and counts them all in it', () => {
    const base = inSilicoPcr(T, true, [F], { k: 12 })
    const make = (n: number): Amplicon[] =>
      Array.from({ length: n }, (_, i) => ({
        fwdPrimer: 'f',
        revPrimer: 'r',
        fwdSite: { primer: 'f', pos3: 1, strand: 1, primerLen: 20, mismatches: [{ fromEnd: 4, primerBase: 'A', templateBase: 'C' }] },
        revSite: { primer: 'r', pos3: 2, strand: -1, primerLen: 20 },
        length: 10000 - i,
        crossed: false,
      }))
    const result: PcrResult = { ...base, mismatchAmplicons: make(MAX_PRODUCTS_DRAWN + 25) }
    const html = panel(result)
    expect(printed(html)).toContain(`Products with mismatches (${MAX_PRODUCTS_DRAWN + 25})`)
    expect(html).toMatch(/<div[^>]*>The 500 shortest of 525 products are drawn\.<\/div>/)
    expect(tableRowsAfter(html, 'Products with mismatches', 'Size (bp)')).toHaveLength(MAX_PRODUCTS_DRAWN)
    expect(gelSizes(html)).toHaveLength(base.amplicons.length + MAX_PRODUCTS_DRAWN)
  })
})

describe('the words of the labels', () => {
  it('say how many mismatches a site has and at which bases, counted from the 3′ end where base 1 is the terminal one', () => {
    expect(mismatchPlaces([{ fromEnd: 7 }])).toBe('1 mismatch at base 7 from the 3′ end')
    expect(mismatchPlaces([{ fromEnd: 1 }, { fromEnd: 9 }])).toBe('2 mismatches at bases 1 and 9 from the 3′ end')
    expect(mismatchPlaces([{ fromEnd: 6 }, { fromEnd: 8 }, { fromEnd: 10 }])).toBe('3 mismatches at bases 6, 8 and 10 from the 3′ end')
  })

  it('give the two bases that face each other for each mismatch, one line each', () => {
    expect(mismatchBases([{ fromEnd: 2, primerBase: 'A', templateBase: 'G' }, { fromEnd: 9, primerBase: 'C', templateBase: 'C' }])).toBe(
      'Base 2 from the 3′ end: primer A, template G\nBase 9 from the 3′ end: primer C, template C',
    )
  })

  it('name no primer of a product that pairs exactly at both ends', () => {
    const exactSite = { primer: 'f', pos3: 1, strand: 1 as const, primerLen: 20 }
    expect(productMismatchLines({ fwdPrimer: 'f', revPrimer: 'r', fwdSite: exactSite, revSite: { ...exactSite, primer: 'r', strand: -1 } })).toEqual([])
  })

  it('print no dash of the kind the app keeps out of its text', () => {
    const text = [mismatchPlaces([{ fromEnd: 3 }, { fromEnd: 5 }]), mismatchBases([{ fromEnd: 3, primerBase: 'A', templateBase: 'C' }]), ...mismatchNotListedLines({ mismatchSitesNotListed: [{ primer: 'x', sites: 1234 }], mismatchPairsNotListed: 200000 })].join('\n')
    expect(text).not.toMatch(/[—–]/)
  })
})
