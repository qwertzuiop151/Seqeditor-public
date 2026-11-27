// "in the digest windows, the name should include the number from my list" (2026-07-28).
//
// The digest windows name enzymes in three places a single component cannot reach uniformly — an SVG
// gel lane label, a table cell that also carries methylation badges, and a warning sentence — so the
// kit number is produced as plain text. The expected values are MEASURED against the shipped kit
// catalogue, not invented: BamHI is tube 505, and AccEBI is an isoschizomer on that same tube.
import { describe, it, expect } from 'vitest'
import { enzymeNameWithKitNumber } from './enzymeDisplayName'

describe('enzymeNameWithKitNumber', () => {
  it('appends the tube number for an enzyme the lab stocks', () => {
    expect(enzymeNameWithKitNumber('BamHI')).toBe('BamHI #505')
    expect(enzymeNameWithKitNumber('EcoRI')).toBe('EcoRI #510')
    expect(enzymeNameWithKitNumber('HindIII')).toBe('HindIII #515')
  })

  it('keeps the entry name AND names the tube when they differ', () => {
    // AccEBI and BamHI are the same bottle. Printing only "BamHI #505" would hide which entry was
    // chosen; printing only "AccEBI" would hide the tube to pick up off the shelf.
    expect(enzymeNameWithKitNumber('AccEBI')).toBe('AccEBI (BamHI #505)')
  })

  it('invents nothing for an enzyme with no tube', () => {
    expect(enzymeNameWithKitNumber('NotAnEnzymeXYZ')).toBe('NotAnEnzymeXYZ')
  })

  it('passes an empty name through', () => {
    expect(enzymeNameWithKitNumber('')).toBe('')
  })
})
