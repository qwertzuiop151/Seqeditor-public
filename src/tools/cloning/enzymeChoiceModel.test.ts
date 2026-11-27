// The enzyme control of Custom cloning (issue #191): one row per enzyme, "every candidate" until the user restricts, and what a remembered choice means.
import { describe, expect, it } from 'vitest'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { enzymeGeometry } from './enzymeGeometry'
import { enzymeGroups } from './enzymeRanking'
import { candidateNames, choiceFromList, enzymesOf, offeredEnzymes, restoreChoice } from './enzymeChoiceModel'

// the enzymes the planners can use, as the window lists them (EnzymeChoice.offered without the .tsx import)
const defs = getAllEnzymeDefs({})
  .filter((e) => enzymeGeometry(e.name) !== null)
  .map((e) => ({ name: e.name, site: e.site }))
const offered = offeredEnzymes(defs)

describe('one row per enzyme (03.11.2026: isoschizomers are not treated differently)', () => {
  it('the library lists 15 usable names for 10 enzymes, and the chooser lists the 10', () => {
    expect(defs).toHaveLength(15)
    expect(offered).toHaveLength(10)
  })

  it('names that cut alike are one row under the kit sheet\'s spelling, the others are ways to find it', () => {
    const byName = (n: string) => offered.find((o) => o.name === n)
    expect(byName('BpiI')?.aliases?.slice().sort()).toEqual(['BbsI', 'BpuAI'])
    expect(byName('LguI')?.aliases).toEqual(['SapI'])
    expect(byName('Esp3I')?.aliases).toEqual(['BsmBI'])
    expect(byName('BsaI')?.aliases).toEqual(['Eco31I'])
    for (const gone of ['BbsI', 'BpuAI', 'SapI', 'BsmBI', 'Eco31I']) expect(byName(gone)).toBeUndefined()
  })

  it('the same recognition sequence is always the same cut here (no neoschizomer is merged, none is split)', () => {
    const sites = new Map<string, Set<string>>()
    for (const d of defs) {
      const g = enzymeGeometry(d.name)!
      const s = sites.get(g.enzyme.site.toUpperCase()) ?? new Set<string>()
      s.add(`${g.enzyme.topSnipOffset}|${g.enzyme.bottomSnipOffset}`)
      sites.set(g.enzyme.site.toUpperCase(), s)
    }
    for (const [site, cuts] of sites) expect(cuts.size, site).toBe(1)
    expect(sites.size).toBe(offered.length)
  })

  it('every row carries a recognition site', () => {
    for (const o of offered) expect(o.site, o.name).toMatch(/^[ACGT]+$/)
  })

  it('the rows are sorted by name, however the library lists the enzymes', () => {
    // the order the planners try the enzymes in is another one (a kit tube first, then the longer overhang): the chooser lists by name
    const rows = (names: string[]) => offeredEnzymes(names.map((name) => ({ name }))).map((o) => o.name)
    expect(rows(['LguI', 'BsaI', 'BpiI', 'AarI'])).toEqual(['AarI', 'BpiI', 'BsaI', 'LguI'])
    expect(rows(['AarI', 'BsaI', 'BpiI', 'LguI'])).toEqual(['AarI', 'BpiI', 'BsaI', 'LguI'])
    // upper and lower case do not order apart: a plain comparison of the letters would put BsaI before bpiI
    expect(rows(['bpiI', 'BsaI', 'AarI'])).toEqual(['AarI', 'bpiI', 'BsaI'])
  })
})

describe('enzymeGroups', () => {
  it('keeps every name that was given and names the group by the kit sheet', () => {
    const g = enzymeGroups(['BbsI', 'BpuAI', 'BpiI'])
    expect(g).toHaveLength(1)
    expect(g[0].name).toBe('BpiI')
    expect(g[0].names.slice().sort()).toEqual(['BbsI', 'BpiI', 'BpuAI'])
  })
})

describe('every candidate until the user restricts', () => {
  it('starts as nine candidates, not EcoPI (2 nt overhang), which stays on offer by hand', () => {
    const c = candidateNames(offered)
    expect(c).toHaveLength(9)
    expect(c).not.toContain('EcoPI')
    expect(offered.map((o) => o.name)).toContain('EcoPI')
  })

  it('an empty list is "every candidate" again, never "no enzyme"', () => {
    expect(choiceFromList([])).toBeNull()
    expect(choiceFromList(['BsaI'])).toEqual(['BsaI'])
    const c = candidateNames(offered)
    expect(enzymesOf(null, c)).toBe(c)
    expect(enzymesOf(['BsaI'], c)).toEqual(['BsaI'])
  })
})

describe('a remembered choice', () => {
  it('resolves a name to the row that carries it, drops what the library no longer offers, and is "all" when nothing is left', () => {
    expect(restoreChoice(['SapI', 'BsaI', 'NoSuchEnzyme', 'BsaI'], offered)).toEqual(['LguI', 'BsaI'])
    expect(restoreChoice(['NoSuchEnzyme'], offered)).toBeNull()
    expect(restoreChoice(null, offered)).toBeNull()
    expect(restoreChoice('BsaI', offered)).toBeNull()
  })
})
