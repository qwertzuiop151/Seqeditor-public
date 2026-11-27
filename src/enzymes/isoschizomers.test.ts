// Grouping must collapse only the enzymes that are genuinely interchangeable — same site AND same
// cut. The values below are the real ones from the enzyme data.
import { describe, it, expect } from 'vitest'
import { groupIsoschizomers, pickRepresentative } from './isoschizomers'
import type { EnzymeCutInRange } from './enzymesInRange'

const cut = (
  name: string,
  position: number,
  site: string,
  topSnipOffset: number,
  bottomSnipOffset: number,
  totalCuts = 1,
): EnzymeCutInRange => ({ name, position, totalCuts, site, topSnipOffset, bottomSnipOffset })

describe('groupIsoschizomers', () => {
  it('merges enzymes with the same site AND the same cut', () => {
    const groups = groupIsoschizomers([
      cut('Sau3AI', 10, 'gatc', 0, 4, 3),
      cut('MboI', 10, 'gatc', 0, 4, 3),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].members.sort()).toEqual(['MboI', 'Sau3AI'])
    expect(groups[0].positions).toEqual([10])
  })

  it('carries the cut geometry out, so the issue #47 filter axes can read it off the group', () => {
    // Without this the ends / site-length / Type IIS axes silently match nothing: every group
    // would arrive with site and both snip offsets undefined.
    const [g] = groupIsoschizomers([cut('BamHI', 10, 'ggatcc', 1, 5, 1)])
    expect(g.site).toBe('ggatcc')
    expect(g.topSnipOffset).toBe(1)
    expect(g.bottomSnipOffset).toBe(5)
  })

  it('keeps DpnI apart from MboI — same site, but blunt instead of a 4 nt overhang', () => {
    const groups = groupIsoschizomers([
      cut('MboI', 10, 'gatc', 0, 4, 3),
      cut('Sau3AI', 10, 'gatc', 0, 4, 3),
      cut('DpnI', 12, 'gatc', 2, 2, 3),
    ])
    expect(groups).toHaveLength(2)
    const names = groups.map((g) => g.name).sort()
    expect(names).toContain('DpnI')
    expect(names).toContain('MboI')
    expect(groups.find((g) => g.name === 'DpnI')!.members).toEqual(['DpnI'])
  })

  it('keeps neoschizomers apart (SmaI blunt vs XmaI sticky, same site)', () => {
    const groups = groupIsoschizomers([
      cut('SmaI', 30, 'cccggg', 3, 3),
      cut('XmaI', 28, 'cccggg', 1, 5),
    ])
    expect(groups).toHaveLength(2)
  })

  it('never merges enzymes whose geometry is unknown', () => {
    const groups = groupIsoschizomers([
      { name: 'MysteryI', position: 5, totalCuts: 1 },
      { name: 'OtherI', position: 5, totalCuts: 1 },
    ])
    expect(groups).toHaveLength(2)
  })

  it('collects every cut position of a group', () => {
    const groups = groupIsoschizomers([
      cut('MboI', 10, 'gatc', 0, 4, 5),
      cut('Sau3AI', 10, 'gatc', 0, 4, 5),
      cut('MboI', 40, 'gatc', 0, 4, 5),
      cut('Sau3AI', 40, 'gatc', 0, 4, 5),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].positions).toEqual([10, 40])
  })

  it('sorts unique cutters first, matching how the map stacks labels', () => {
    const groups = groupIsoschizomers([
      cut('MboI', 5, 'gatc', 0, 4, 7),
      cut('EcoRI', 90, 'gaattc', 1, 5, 1),
    ])
    expect(groups.map((g) => g.name)).toEqual(['EcoRI', 'MboI'])
  })
})

describe('pickRepresentative', () => {
  it('prefers the enzyme people actually name', () => {
    // Without the preference list this would return BnaI (shortest) — you would look for BamHI.
    expect(pickRepresentative(['BnaI', 'BamHI', 'AccEBI', 'Bsp4009I'])).toBe('BamHI')
  })

  it('prefers the name on the lab\'s own kit sheet over the better-known one (#69)', () => {
    // CHANGED with the requirement: this used to expect 'MboI'. MboI is the more famous name, but
    // it is not what is in this freezer — the sheet lists Bsp143I (#544), and the user asked for
    // the name one can actually pick off a shelf and put in a protocol.
    expect(pickRepresentative(['Bsp143I', 'Sau3AI', 'MboI'])).toBe('Bsp143I')
    // The hand-kept list still decides among enzymes the lab does NOT stock.
    expect(pickRepresentative(['Bsu8565I', 'AflII'])).toBe('AflII')
  })

  it('falls back to the shortest name, then alphabetical, for unknowns', () => {
    expect(pickRepresentative(['Bsu8565I', 'MthAI', 'Atu1II'])).toBe('MthAI')
    expect(pickRepresentative(['Zzz1I', 'Aaa1I'])).toBe('Aaa1I')
  })
})
