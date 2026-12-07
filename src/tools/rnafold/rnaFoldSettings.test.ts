// The settings of one fold and what the window reads off them: when a result on show no longer answers the row, and how the frequency of the MFE structure is written.
import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPERATURE, MAX_TEMPERATURE, MIN_TEMPERATURE, percentText, sameSettings, type FoldSettings } from './rnaFoldSettings'

const base: FoldSettings = { from: 1, to: 74, molecule: 'rna', lonelyPairs: 'excluded', temperature: 37 }

describe('sameSettings', () => {
  it('is true for the same asking and false when any one of the five things differs', () => {
    expect(sameSettings(base, { ...base })).toBe(true)
    for (const other of [{ from: 2 }, { to: 73 }, { molecule: 'dna' as const }, { lonelyPairs: 'allowed' as const }, { temperature: 25 }]) expect(sameSettings(base, { ...base, ...other }), JSON.stringify(other)).toBe(false)
  })
})

describe('percentText', () => {
  it('writes two decimals and "< 0.01" where the frequency is smaller but not zero', () => {
    expect(percentText(0.17566178)).toBe('17.57')
    expect(percentText(1)).toBe('100.00')
    expect(percentText(0)).toBe('0.00')
    expect(percentText(0.00001)).toBe('< 0.01')
    expect(percentText(0.0001)).toBe('0.01')
  })
})

describe('the temperature the field offers', () => {
  it('starts at 37 C inside a range of 0 to 100 C', () => {
    expect([MIN_TEMPERATURE, DEFAULT_TEMPERATURE, MAX_TEMPERATURE]).toEqual([0, 37, 100])
  })
})
