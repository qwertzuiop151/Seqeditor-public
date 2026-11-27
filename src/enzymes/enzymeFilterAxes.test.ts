// The four filter axes for issue #47. Real enzyme geometry from the enzyme data, so the end-type
// classification is checked against actual values rather than invented ones.
import { describe, it, expect } from 'vitest'
import {
  applyEnzymeFilters,
  defaultFilterState,
  describeCuts,
  endKind,
  isTypeIIS,
  siteBucket,
  type FilterableGroup,
} from './enzymeFilterAxes'

const g = (
  name: string,
  totalCuts: number,
  positions: number[],
  site?: string,
  top?: number,
  bottom?: number,
  members: string[] = [name],
): FilterableGroup => ({ name, members, totalCuts, positions, site, topSnipOffset: top, bottomSnipOffset: bottom })

describe('endKind', () => {
  it('reads the real geometry', () => {
    expect(endKind(3, 3)).toBe('blunt') // SmaI
    expect(endKind(1, 5)).toBe('five-prime') // BamHI, EcoRI
    expect(endKind(5, 1)).toBe('three-prime') // KpnI, PstI
    expect(endKind(undefined, 4)).toBeNull()
  })
})

describe('siteBucket', () => {
  it('buckets by recognition-site length, 7+ together', () => {
    expect(siteBucket('gatc')).toBe(4)
    expect(siteBucket('ggatcc')).toBe(6)
    expect(siteBucket('gcggccgc')).toBe(7)
    expect(siteBucket(undefined)).toBeNull()
  })
})

describe('isTypeIIS', () => {
  it('spots a cut outside the recognition site', () => {
    expect(isTypeIIS('ggtctc', 7, 11)).toBe(true) // BsaI cuts downstream of GGTCTC
    expect(isTypeIIS('ggatcc', 1, 5)).toBe(false) // BamHI cuts inside its own site
  })
})

describe('applyEnzymeFilters', () => {
  const groups = [
    g('EcoRI', 1, [10], 'gaattc', 1, 5),
    g('BamHI', 2, [30, 60], 'ggatcc', 1, 5),
    g('MboI', 7, [5, 25, 45], 'gatc', 0, 4, ['MboI', 'Sau3AI']),
    g('SmaI', 1, [80], 'cccggg', 3, 3),
    g('KpnI', 3, [90], 'ggtacc', 5, 1),
    g('BsaI', 1, [95], 'ggtctc', 7, 11),
  ]

  it('opens on unique cutters only — the agreed default', () => {
    const { kept, hidden } = applyEnzymeFilters(groups, defaultFilterState())
    expect(kept.map((k) => k.name)).toEqual(['EcoRI', 'SmaI', 'BsaI'])
    expect(hidden).toBe(3)
  })

  it('widens by total cut count', () => {
    const f = { ...defaultFilterState(), totalCuts: 'max2' as const }
    expect(applyEnzymeFilters(groups, f).kept.map((k) => k.name)).toEqual(['EcoRI', 'BamHI', 'SmaI', 'BsaI'])
  })

  it('filters on cuts INSIDE the selection independently of the construct total', () => {
    const f = { ...defaultFilterState(), totalCuts: 'any' as const, inRange: 'atLeast2' as const }
    expect(applyEnzymeFilters(groups, f).kept.map((k) => k.name)).toEqual(['BamHI', 'MboI'])
  })

  it('filters by the ends it leaves', () => {
    const f = { ...defaultFilterState(), totalCuts: 'any' as const, ends: new Set(['blunt' as const]) }
    expect(applyEnzymeFilters(groups, f).kept.map((k) => k.name)).toEqual(['SmaI'])
    const f2 = { ...defaultFilterState(), totalCuts: 'any' as const, ends: new Set(['three-prime' as const]) }
    expect(applyEnzymeFilters(groups, f2).kept.map((k) => k.name)).toEqual(['KpnI'])
  })

  it('filters by recognition-site length, and Type IIS is its own category', () => {
    // ONE axis: asking for 4 bp sites must NOT also return BsaI, whose site is 6 bp even though it
    // cuts downstream. Type IIS is a value of this axis, not an exemption from it.
    const four = { ...defaultFilterState(), totalCuts: 'any' as const, siteLengths: new Set([4 as const]) }
    expect(applyEnzymeFilters(groups, four).kept.map((k) => k.name)).toEqual(['MboI'])
    const iis = { ...defaultFilterState(), totalCuts: 'any' as const, siteLengths: new Set(['iis' as const]) }
    expect(applyEnzymeFilters(groups, iis).kept.map((k) => k.name)).toEqual(['BsaI'])
    const six = { ...defaultFilterState(), totalCuts: 'any' as const, siteLengths: new Set([6 as const]) }
    expect(applyEnzymeFilters(groups, six).kept.map((k) => k.name)).toEqual(['EcoRI', 'BamHI', 'SmaI', 'KpnI'])
  })

  it('searches across all members of a group', () => {
    const f = { ...defaultFilterState(), totalCuts: 'any' as const, search: 'sau3' }
    expect(applyEnzymeFilters(groups, f).kept.map((k) => k.name)).toEqual(['MboI'])
  })

  it('keeps rows whose geometry is unknown rather than hiding them', () => {
    const unknown = [g('MysteryI', 1, [3])]
    const f = { ...defaultFilterState(), ends: new Set(['blunt' as const]), siteLengths: new Set([6 as const]) }
    expect(applyEnzymeFilters(unknown, f).kept.map((k) => k.name)).toEqual(['MysteryI'])
  })

  it('always reports how many rows it removed', () => {
    const { hidden } = applyEnzymeFilters(groups, { ...defaultFilterState(), totalCuts: 'unique' })
    expect(hidden).toBe(3)
  })
})

describe('describeCuts', () => {
  it('states the counts in words, not colour', () => {
    expect(describeCuts(g('EcoRI', 1, [10]))).toBe('1× in construct · 1× in selection')
    expect(describeCuts(g('BamHI', 2, [30, 60]))).toBe('2× in construct · 2× in selection')
  })
})
