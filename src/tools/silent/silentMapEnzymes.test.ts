// Picking an enzyme must not unmark the others (issue #123, 2026-08-28).
//
// The embedded map in the silent-mutation window marked either the picked enzymes OR — before any
// pick — every site that could be removed:
//
//     const mapEnzymeNames = pickedEnzymeNames.length > 0 ? pickedEnzymeNames : removableHere
//
// so the FIRST click on a cut site made every alternative disappear in one step, which is what got
// reported (as a filter being applied, since that is what it looks like from outside). The two are
// not competing statements — what is picked is already told apart by the proposal marks — so the
// set is now the union.
//
// The union and the caption are functions of silentWindowDerivations.ts, tested as functions below. That the WINDOW hands the map the union (and not the picked names alone) and prints the
// caption with the right counts is pinned on the real window in
// theSilentWindowOffersWhatIsTickedAndWritesItWhereItLiesAndRemembersOnlyAListOfSitesToRemove.test.tsx (review finding cst-02); two source guards that stood here, on the text of the
// window, are gone with it, and so are the guards on the text of the window about the single Apply button and the reset of the chosen sites by a goal switch (the same file pins both on the
// window).
import { describe, it, expect } from 'vitest'
import { mapCaptionOf, mapEnzymeNamesOf } from './silentWindowDerivations'

describe('the silent-mutation map keeps the overview after a pick', () => {
  it('picked and removable are unioned, picked first', () => {
    expect(mapEnzymeNamesOf(['BamHI'], ['EcoRI', 'HindIII'])).toEqual(['BamHI', 'EcoRI', 'HindIII'])
    expect(mapEnzymeNamesOf([], ['EcoRI', 'HindIII'])).toEqual(['EcoRI', 'HindIII'])
    expect(mapEnzymeNamesOf(['BamHI'], [])).toEqual(['BamHI'])
  })

  it('the first pick does not replace the overview: every removable site is still marked after it', () => {
    const removable = ['EcoRI', 'HindIII', 'XhoI', 'NcoI']
    const afterThePick = mapEnzymeNamesOf(['XhoI'], removable)
    for (const n of removable) expect(afterThePick).toContain(n)
    expect(afterThePick[0]).toBe('XhoI')
  })

  it('the union de-duplicates case-insensitively and prints the name that was picked (one name, two spellings, #82)', () => {
    expect(mapEnzymeNamesOf(['BamHI'], ['EcoRI', 'bamhi'])).toEqual(['BamHI', 'EcoRI'])
    expect(mapEnzymeNamesOf(['Bsp143I', 'MboI'], ['MBOI', 'Sau3AI'])).toEqual(['Bsp143I', 'MboI', 'Sau3AI'])
  })

  it('and the caption is told both counts, not just the total, and names both', () => {
    const base = { selection: { start: 0, end: 99 }, marks: 0, proposals: 0 }
    expect(mapCaptionOf({ ...base, picked: 1, marked: 3 })).toBe('1-100 · 1 selected, 2 further enzymes with a removable site')
    expect(mapCaptionOf({ ...base, picked: 0, marked: 3 })).toBe('1-100 · 3 enzymes with a removable site')
    expect(mapCaptionOf({ ...base, picked: 3, marked: 3 })).toBe('1-100 · 3 selected enzymes')
  })
})
