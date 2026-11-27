// The two number fields of the PCR window ("Product up to (bp)" and "Exact 3' match (nt)") keep what is typed until it is a valid number (review findings pcr1-05 / pcr2-04 and
// pcr1-07 / pcr2-03 / pcr2-09). Both clamped EVERY keystroke into their bounds and wrote the result back into the field: typing 5000 over the selected 10000 gave 100 -> 1000 ->
// 10000 -> 100000, typing 14 over the selected 12 gave 10 -> 20, and 12.5 was accepted as a 3' match length (site 124.5, product 930.5 bp).
// The fields are the shared NumberInput now. The typing is replayed through ITS parser with the bounds the real controls carry (the rendered markup of PcrMatchControl,
// the constants of the product field), not through a copy of the old handler.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseNumberDraft } from '../../ui/NumberInput'
import PcrMatchControl from './PcrMatchControl'
import { MATCH_K_MAX, MATCH_K_MIN, PRODUCT_UP_TO_MIN } from './pcrWorkbench'
import { inSilicoPcr } from './inSilicoPcr'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

/** What the field's value is after the keys were typed over a selected value (select all, then type): the field keeps the text, only a valid number is handed on. */
function typeOverSelected(value: number, keys: string, min: number, max = Infinity): number {
  let draft = ''
  let state = value
  for (const ch of keys) {
    draft += ch
    const n = parseNumberDraft(draft, min, max, true)
    if (n != null && n !== state) state = n
  }
  return state
}

const attr = (html: string, name: string) => Number(new RegExp(`${name}="(\\d+)"`).exec(html)?.[1])

describe('Exact 3′ match (nt)', () => {
  const html = renderToStaticMarkup(createElement(PcrMatchControl, { k: 12, onChange: () => {} }))
  const min = attr(html, 'min')
  const max = attr(html, 'max')

  it('is a field from 10 to 20 that shows the value in force', () => {
    expect([min, max]).toEqual([10, 20])
    expect(MATCH_K_MIN).toBe(10)
    expect(MATCH_K_MAX).toBe(20)
    expect(attr(html, 'value')).toBe(12)
  })

  it('takes 14, 15, 12 and 19 when they are typed over the selected 12 (the old field gave 20 for every one of them)', () => {
    for (const typed of [14, 15, 12, 19]) expect(typeOverSelected(12, String(typed), min, max), `typed ${typed}`).toBe(typed)
  })

  it('does not hand on what is not a whole number in range: the first digit of 14, a fraction, an empty field', () => {
    expect(parseNumberDraft('1', min, max)).toBeNull() // the first key of 14: below the floor of 10, the field keeps the text
    expect(parseNumberDraft('12.5', min, max)).toBeNull() // a fraction was accepted and gave site 124.5 and a product of 930.5 bp
    expect(parseNumberDraft('', min, max)).toBeNull() // an emptied field snapped back to 12 at once
    expect(parseNumberDraft('25', min, max)).toBe(20) // above the ceiling is the ceiling
  })

  it('so no fraction reaches the matcher (the value in force is always a whole number)', () => {
    // independent size: forward 25 nt with the 3' base at 125, reverse 30 nt with the 3' base at 1001: 25 + 30 - 1 + (1001 - 125) = 930
    const bases = 'ACGT'
    let x = 7
    const t = Array.from({ length: 3000 }, () => bases[((x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16) % 4]).join('')
    const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c] ?? 'N').join('')
    const primers = [
      { name: 'F', sequence: t.slice(100, 125) },
      { name: 'R', sequence: comp(t.slice(1000, 1030)) },
    ]
    for (const typed of ['12.5', '13', '1', '12']) {
      const k = typeOverSelected(12, typed, min, max)
      const r = inSilicoPcr(t, true, primers, { k })
      expect(Number.isInteger(k), `typed ${typed}`).toBe(true)
      expect(r.sites.every((s) => Number.isInteger(s.pos3))).toBe(true)
      expect(r.amplicons.map((a) => a.length)).toEqual([930])
    }
  })

  it('is the shared NumberInput, not an input with a clamping handler', () => {
    const src = read('./PcrMatchControl.tsx')
    expect(src).toMatch(/<NumberInput\s+min=\{MATCH_K_MIN\}\s+max=\{MATCH_K_MAX\}\s+value=\{k\}\s+onCommit=\{onChange\}/)
    expect(src).not.toMatch(/Number\(e\.target\.value\)/)
  })
})

describe('Product up to (bp)', () => {
  it('takes 5000, 20000 and 2000 when they are typed over the selected 10000 (the old field gave 100000, 1000000 and 100000)', () => {
    for (const typed of [5000, 20000, 2000]) expect(typeOverSelected(10000, String(typed), PRODUCT_UP_TO_MIN), `typed ${typed}`).toBe(typed)
  })

  it('does not hand on the digits on the way: 5 and 50 are below the smallest size', () => {
    expect(PRODUCT_UP_TO_MIN).toBe(100)
    expect(parseNumberDraft('5', PRODUCT_UP_TO_MIN)).toBeNull()
    expect(parseNumberDraft('50', PRODUCT_UP_TO_MIN)).toBeNull()
    expect(parseNumberDraft('', PRODUCT_UP_TO_MIN)).toBeNull() // the field can be emptied and retyped; it showed 10000 again at once
  })

  it('is the shared NumberInput on the value that the pair search is run with', () => {
    const src = read('./PcrWorkbenchView.tsx')
    expect(src).toMatch(/<NumberInput\s+min=\{PRODUCT_UP_TO_MIN\}[^>]*value=\{maxProduct\}\s+onCommit=\{setMaxProduct\}/)
    expect(src).not.toMatch(/setMaxProduct\(Math\.max/)
    expect(src).not.toMatch(/Number\(e\.target\.value\)/)
  })
})
