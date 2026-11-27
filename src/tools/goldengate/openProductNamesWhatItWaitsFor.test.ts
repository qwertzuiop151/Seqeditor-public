// The title of the disabled "Open product" button: it says which condition is missing, the same condition that decides whether the button is enabled (no ring, or a ring that still carries recognition sites).
import { describe, expect, it } from 'vitest'
import { productUnavailableReason } from './assemblyState'

describe('why Open product is not available', () => {
  it('says that a closed ring is required where the parts close none', () => {
    expect(productUnavailableReason(null, 'BsaI')).toBe('Requires a closed ring.')
  })

  it('names the enzyme whose sites the closed ring still carries', () => {
    expect(productUnavailableReason({ sites: 2 }, 'BsaI')).toBe('The ring still carries BsaI sites.')
    expect(productUnavailableReason({ sites: 1 }, undefined)).toBe('The ring still carries recognition sites.')
  })

  it('has no reason (the button is available) for a closed ring without a site', () => {
    expect(productUnavailableReason({ sites: 0 }, 'BsaI')).toBeNull()
  })
})
