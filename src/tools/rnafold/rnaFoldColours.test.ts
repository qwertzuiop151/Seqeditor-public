// The colour scale of the base colouring: 40 steps from blue (0) to yellow (1), readable under red-green colour vision deficiency, with the letter colour chosen by the brightness of the fill.
import { describe, expect, it } from 'vitest'
import { PALETTE, SCALE_STEPS, colourOf, luminance, textColourOn } from './rnaFoldColours'

describe('the scale', () => {
  it('has 40 steps from the blue end to the yellow end', () => {
    expect(SCALE_STEPS).toBe(40)
    expect(PALETTE).toHaveLength(40)
    expect(PALETTE[0]).toBe('#00204d')
    expect(PALETTE[39]).toBe('#ffea46')
  })
  it('gets lighter step by step, so the order of the values can be read from the brightness alone', () => {
    for (let k = 1; k < PALETTE.length; k++) expect(luminance(PALETTE[k]), `step ${k}`).toBeGreaterThanOrEqual(luminance(PALETTE[k - 1]) - 1e-9)
  })
  it('runs from a blue that is mostly blue to a yellow that is hardly blue at all: the blue part falls from the first to the last step, the red and green parts rise', () => {
    const part = (c: string, k: 1 | 3 | 5) => parseInt(c.slice(k, k + 2), 16)
    expect(part(PALETTE[0], 5)).toBeGreaterThan(part(PALETTE[0], 1))
    expect(part(PALETTE[39], 5)).toBeLessThan(part(PALETTE[39], 1))
    expect(part(PALETTE[39], 3)).toBeGreaterThan(part(PALETTE[0], 3))
  })
})

describe('the colour of a value', () => {
  it('maps 0 to the blue end, 1 to the yellow end and clamps what lies outside', () => {
    expect(colourOf(0)).toBe(PALETTE[0])
    expect(colourOf(1)).toBe(PALETTE[39])
    expect(colourOf(-3)).toBe(PALETTE[0])
    expect(colourOf(7)).toBe(PALETTE[39])
    expect(colourOf(0.5)).toBe(PALETTE[20])
  })
  it('takes the blue end for a value that is not a number', () => {
    expect(colourOf(NaN)).toBe(PALETTE[0])
  })
})

describe('the letter colour', () => {
  it('is white on the dark half and dark on the light half', () => {
    expect(textColourOn(PALETTE[0])).toBe('#ffffff')
    expect(textColourOn(PALETTE[39])).toBe('#111111')
  })
})
