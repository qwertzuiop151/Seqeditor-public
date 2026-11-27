import { describe, it, expect } from 'vitest'
import { bpsToRegexString, reverseComplementSite, isValidSite } from './bpsToRegex'
import { DEFAULT_FILTER, SPECIAL_FILTERS } from './specialFilters'

describe('bpsToRegex helpers', () => {
  it('leaves unambiguous bases unchanged', () => {
    expect(bpsToRegexString('gaattc')).toBe('gaattc')
  })

  it('expands each IUPAC code to a character class', () => {
    expect(bpsToRegexString('rykmswbdhvn')).toBe(
      '[ga][tc][gt][ac][gc][at][gtc][gat][act][gca][agct]',
    )
  })

  it('reverse-complements an unambiguous site', () => {
    expect(reverseComplementSite('ggtctc')).toBe('gagacc')
    expect(reverseComplementSite('gaattc')).toBe('gaattc') // palindrome
  })

  it('reverse-complements ambiguous sites correctly (self-complement of s/w/n)', () => {
    expect(reverseComplementSite('rn')).toBe('ny') // revcomp(r,n)= comp(n)comp(r)=n,y
  })

  it('validates recognition sites', () => {
    expect(isValidSite('ggtctc')).toBe(true)
    expect(isValidSite('ggNtc')).toBe(true)
    expect(isValidSite('ggxtc')).toBe(false)
    expect(isValidSite('')).toBe(false)
  })
})

describe('DEFAULT_FILTER — shows nothing until the user opts in', () => {
  it('is empty by default (no cut sites shown out of the box)', () => {
    // Author decision 2026-07-14: a clean map by default; enzymes are ticked
    // explicitly. An empty set is applied via the NONE sentinel = "show nothing".
    expect(DEFAULT_FILTER).toEqual([])
  })

  it('type2s special option matches OVE exactly', () => {
    expect(SPECIAL_FILTERS.type2s).toEqual({
      value: 'type2s',
      label: 'Type IIS Enzymes',
      isSpecialGroup: true,
    })
  })
})
