// The point of the helper is that it does NOT follow the machine's locale — on a German Windows a
// bare toLocaleString() renders 4000 as "4.000", which an English reader parses as a decimal.
import { describe, it, expect } from 'vitest'
import { formatNumber, formatBp, formatDecimal } from './formatNumber'

describe('formatNumber', () => {
  it('groups thousands with commas regardless of the host locale', () => {
    expect(formatNumber(4000)).toBe('4,000')
    expect(formatNumber(1051)).toBe('1,051')
    expect(formatNumber(1234567)).toBe('1,234,567')
  })

  it('leaves small numbers alone', () => {
    expect(formatNumber(0)).toBe('0')
    expect(formatNumber(999)).toBe('999')
  })

  it('never emits a dot as a thousands separator', () => {
    expect(formatNumber(4000)).not.toContain('.')
  })

  it('survives a non-finite value instead of throwing', () => {
    expect(formatNumber(Number.NaN)).toBe('NaN')
  })
})

describe('formatBp', () => {
  it('appends the unit', () => {
    expect(formatBp(550)).toBe('550 bp')
    expect(formatBp(4000)).toBe('4,000 bp')
  })
})

describe('formatDecimal', () => {
  it('writes the decimals asked for, whatever the machine locale is', () => {
    expect(formatDecimal(1.1, 1)).toBe('1.1')
    expect(formatDecimal(25, 1)).toBe('25.0')
    expect(formatDecimal(0.2, 1)).toBe('0.2')
    expect(formatDecimal(1234.56, 1)).toBe('1,234.6')
    expect(formatDecimal(0.15, 2)).toBe('0.15')
  })
  it('leaves a number that is none as text', () => {
    expect(formatDecimal(Infinity, 1)).toBe('Infinity')
    expect(formatDecimal(NaN, 1)).toBe('NaN')
  })
})
