import { describe, it, expect } from 'vitest'
import { cutCountsFor } from './enzymeCounts'
import { getKnownEnzyme, buildEnzyme } from './enzymeData'

describe('cutCountsFor', () => {
  it('counts a Type IIS enzyme (BsaI) via OVE’s own algorithm', () => {
    const bsaI = getKnownEnzyme('BsaI')!
    expect(bsaI).toBeTruthy()
    // two GGTCTC sites → 2 cuts
    const seq = 'aaaaGGTCTCaaaaaaaaaaGGTCTCaaaaaaaaaaaa'.toLowerCase()
    expect(cutCountsFor([bsaI], seq, false)[bsaI.name.toLowerCase()]).toBe(2)
  })

  it('counts a plain palindromic cutter once per site', () => {
    const ecoRI = getKnownEnzyme('EcoRI')!
    const seq = 'ttttGAATTCttttGAATTCtttt'.toLowerCase()
    expect(cutCountsFor([ecoRI], seq, false)[ecoRI.name.toLowerCase()]).toBe(2)
  })

  it('omits enzymes that do not cut', () => {
    const ecoRI = getKnownEnzyme('EcoRI')!
    expect(cutCountsFor([ecoRI], 'aaaacccctttt', false)).toEqual({})
  })

  it('handles a custom enzyme', () => {
    const custom = buildEnzyme({ name: 'MyEnz', site: 'acgtacgt', topSnipOffset: 2, bottomSnipOffset: 6 })
    const seq = 'ggggACGTACGTgggg'.toLowerCase()
    expect(cutCountsFor([custom], seq, false)['myenz']).toBe(1)
  })

  it('returns {} for empty sequence or no enzymes', () => {
    expect(cutCountsFor([], 'acgt', false)).toEqual({})
    expect(cutCountsFor([getKnownEnzyme('EcoRI')!], '', false)).toEqual({})
  })
})
