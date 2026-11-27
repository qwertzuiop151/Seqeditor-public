// The candidate order the planners try Type IIS enzymes in (issue #191): enzymes that cut alike are one candidate, a kit tube first, then
// the longer overhang, then the order given.
import { describe, it, expect } from 'vitest'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { enzymeGeometry } from './enzymeGeometry'
import { DEFAULT_ENZYMES, MIN_DEFAULT_OVERHANG, defaultCandidates, rankEnzymes } from './enzymeRanking'

describe('rankEnzymes (#191)', () => {
  it('collapses enzymes with the same cut to one name', () => {
    // BsaI and Eco31I share GGTCTC and the same snip offsets; only one survives.
    expect(rankEnzymes(['Eco31I', 'BsaI'])).toHaveLength(1)
  })

  it('names a group of identical cuts by the spelling the kit sheet uses, either way round', () => {
    // SapI and LguI share GCTCTTC; the sheet spells LguI (tube 581), not SapI.
    expect(rankEnzymes(['SapI', 'LguI'])).toEqual(['LguI'])
    expect(rankEnzymes(['LguI', 'SapI'])).toEqual(['LguI'])
  })

  it('counts a stocked TUBE under any of its names: SapI is the LguI tube, BsmBI the Esp3I tube, BbsI the BpiI tube', () => {
    // This was wrong at first (stock was judged on the spelling alone), which pushed AarI in front of SapI and flipped the lab architecture
    // of pDC143 without anything saying so.
    expect(rankEnzymes(['AarI', 'SapI'])).toEqual(['SapI', 'AarI'])
    expect(rankEnzymes(['AarI', 'BsmBI'])[0]).toBe('BsmBI')
    expect(rankEnzymes(['AarI', 'BbsI'])[0]).toBe('BbsI')
  })

  it('keeps the order of the old default list, which the lab architecture of pDC143 was built on', () => {
    // the five names are written out: the constant of the planners is no measure of itself
    const old = ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI']
    expect(DEFAULT_ENZYMES).toEqual(old)
    expect(rankEnzymes(old)).toEqual(old)
  })

  it('ranks a 4 nt overhang before a 3 nt one among enzymes the lab does not stock', () => {
    // AarI leaves 4 nt, BcoKI 3 nt; neither is on the kit sheet.
    expect(rankEnzymes(['BcoKI', 'AarI'])).toEqual(['AarI', 'BcoKI'])
  })

  it('drops a name the planners cannot use', () => {
    // EcoRI is not Type IIS; it has no geometry and is left out (unusableEnzymes reports it elsewhere).
    expect(rankEnzymes(['EcoRI', 'BsaI'])).toEqual(['BsaI'])
  })
})

describe('defaultCandidates (#191, EcoPI out of the automatic choice)', () => {
  // the enzymes the planners can use, as the chooser lists them (EnzymeChoice.usableEnzymes without the .tsx import)
  const usable = getAllEnzymeDefs({}).filter((e) => enzymeGeometry(e.name) !== null).map((e) => e.name)

  it('leaves EcoPI (type III, 2 nt overhang) out of the automatic choice, and nothing with a holding overhang', () => {
    expect(usable).toContain('EcoPI') // the library does offer it, so it stays selectable by hand
    const start = defaultCandidates(usable)
    expect(start).not.toContain('EcoPI')
    for (const n of start) expect(enzymeGeometry(n)!.overhangLen).toBeGreaterThanOrEqual(MIN_DEFAULT_OVERHANG)
    // exactly the candidates that were there before, minus EcoPI
    expect(start).toEqual(rankEnzymes(usable).filter((n) => n !== 'EcoPI'))
    expect(start).toHaveLength(9)
  })

  it('still plans with EcoPI when it is chosen by hand, ranked like any other enzyme (last: shortest overhang)', () => {
    const ranked = rankEnzymes(['EcoPI', 'BsaI', 'AarI'])
    expect(ranked).toContain('EcoPI')
    expect(ranked[ranked.length - 1]).toBe('EcoPI')
  })

  it('keeps the old default list as it was', () => {
    expect(defaultCandidates(['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI'])).toEqual(['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI'])
  })
})
