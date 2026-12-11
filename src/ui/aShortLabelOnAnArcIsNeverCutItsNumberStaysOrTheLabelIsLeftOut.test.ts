// `fitLabels` (src/ui/ringDrawing.ts): the labels of the arcs of a ring ("PCR 1" ... "PCR 5") are told all the same way, whole or all by their numbers, in one type size, and never cut with an ellipsis, because the
// number is what tells one arc from the next; an arc that cannot hold even its number is left blank and does not decide for the others.
import { describe, expect, it } from 'vitest'
import { fitLabels } from './ringDrawing'

/** An arc that holds `at15` letters at 15 px holds proportionally more in a smaller type. */
const arc = (at15: number) => (px: number) => Math.floor((at15 * 15) / px)
const labels = ['PCR 1', 'PCR 2', 'PCR 3']

describe('fitLabels', () => {
  it('tells every label whole at the full size where every arc has room', () => {
    expect(fitLabels(labels, 15, [arc(6), arc(6), arc(6)])).toEqual(labels.map((text) => ({ text, px: 15 })))
  })

  it('goes down in type for all arcs together before it gives up a word', () => {
    // the narrowest holds 4 letters at 15 px, so 5 letters need 12 px (floor(60 / 12) = 5)
    const told = fitLabels(labels, 15, [arc(7), arc(4), arc(7)])
    expect(told.map((t) => t.text)).toEqual(labels)
    expect(new Set(told.map((t) => t.px))).toEqual(new Set([12]))
  })

  it('tells EVERY arc by its number where one label does not fit even in the least type, in one size', () => {
    const told = fitLabels(labels, 15, [arc(7), arc(2), arc(7)])
    expect(told.map((t) => t.text)).toEqual(['1', '2', '3'])
    expect(new Set(told.map((t) => t.px)).size).toBe(1)
  })

  it('leaves an arc blank that cannot hold its number, and lets the others keep the whole label', () => {
    expect(fitLabels(labels, 15, [arc(7), () => 0, arc(7)])).toEqual([
      { text: 'PCR 1', px: 15 },
      { text: '', px: 15 },
      { text: 'PCR 3', px: 15 },
    ])
  })

  it('works where the type size is not a whole number and where it is already the least', () => {
    expect(fitLabels(labels, 10.4, [arc(7), arc(7), arc(7)]).every((t) => t.text !== '')).toBe(true)
    expect(fitLabels(['PCR 1'], 10, [() => 5])).toEqual([{ text: 'PCR 1', px: 10 }])
  })

  it('never cuts: every text is a whole label, a whole number or empty', () => {
    for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) for (const t of fitLabels(['PCR 12', 'PCR 3'], 15, [arc(a), arc(b)])) expect(t.text).toMatch(/^(PCR 12|PCR 3|12|3|)$/)
  })

  it('takes a one-word label as it is', () => {
    expect(fitLabels(['GFP'], 15, [arc(3)])).toEqual([{ text: 'GFP', px: 15 }])
  })

  it('has nothing to tell where there are no arcs', () => {
    expect(fitLabels([], 15, [])).toEqual([])
  })
})
