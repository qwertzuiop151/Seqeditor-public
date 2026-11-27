// Golden Gate systems: which enzymes a system may be given (those that cut OUTSIDE their site and leave a 5' overhang, so that the overhang is free to be chosen and the site is gone from the
// product) and how the name a system holds is resolved to a definition (the user's own enzymes first, by name or alias; the lab's alias PaqCI stays PaqCI). Found by the mutation test of the core
// (dev/golden-gate/golden-gate-core-mutation-test.mjs): `systemEnzymeOptions` had no test of what it offers, only a check that the window calls it. No shipped enzyme sits on the boundaries of
// the rule (none cuts right at the end of its site, none is a blunt cutter that cuts outside its site, none has an ambiguity code and cuts outside), so the boundaries are tested with the
// user's own enzymes, which the list takes in as well.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEnzyme } from '../../enzymes/enzymeData'
import { mergeCustomEnzymes } from '../../enzymes/enzymeStorage'
import { resolveEnzyme, systemEnzymeOptions } from './systemEnzyme'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

const spec = (name: string, site: string, top: number, bottom: number, aliases?: string[]) => buildEnzyme({ name, site, topSnipOffset: top, bottomSnipOffset: bottom, isType2S: true, aliases })
const own = (...list: ReturnType<typeof spec>[]) => mergeCustomEnzymes(Object.fromEntries(list.map((e) => [e.name.toLowerCase(), e])))
const names = () => systemEnzymeOptions().map((o) => o.name)

describe('the enzymes a system may be given', () => {
  it('are the Type IIS enzymes of the Golden Gate grammars, the lab name PaqCI of AarI among them, with the site of the enzyme', () => {
    const offered = systemEnzymeOptions()
    for (const name of ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI', 'PaqCI']) expect(names(), name).toContain(name)
    expect(offered.find((o) => o.name === 'BsaI')?.site).toBe('GGTCTC')
    expect(offered.find((o) => o.name === 'PaqCI')?.site).toBe(offered.find((o) => o.name === 'AarI')?.site)
  })

  it('are no enzyme that cuts inside its site (EcoRI), no blunt cutter (EcoRV), no cutter with a 3 prime overhang (KpnI)', () => {
    for (const name of ['EcoRI', 'EcoRV', 'KpnI', 'BamHI']) expect(names(), name).not.toContain(name)
  })

  it('are sorted by name, the case aside', () => {
    const list = names()
    expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })))
  })

  it('take in an enzyme of the user that cuts right at the end of its site, and leave out one that is blunt, one that has a 3 prime overhang and one that has no clean site', () => {
    own(
      spec('ZeroSpacerX', 'ggtctc', 6, 10), // the cut follows the site at once, overhang of 4
      spec('BluntOutsideX', 'ggtctc', 7, 7), // blunt, though outside
      spec('ThreePrimeOutsideX', 'ggtctc', 11, 7), // the bottom strand is cut first
      spec('AmbiguousX', 'ggtctn', 7, 11), // the site holds a base that is no base
      { ...spec('NoSiteX', 'ggtctc', 0, 4), site: '' }, // no site at all
    )
    expect(names()).toContain('ZeroSpacerX')
    for (const name of ['BluntOutsideX', 'ThreePrimeOutsideX', 'AmbiguousX', 'NoSiteX']) expect(names(), name).not.toContain(name)
  })
})

describe('the name of an enzyme that a system holds', () => {
  it('is resolved without regard to blanks and case: the enzyme is the shipped one under its own name', () => {
    expect(resolveEnzyme('  BsaI ')?.name).toBe('BsaI')
    expect(resolveEnzyme('bsai')?.name).toBe('BsaI')
    expect(resolveEnzyme('')).toBeUndefined()
    expect(resolveEnzyme('   ')).toBeUndefined()
    expect(resolveEnzyme('NoSuchEnzymeAtAll')).toBeUndefined()
  })

  it('is looked up in the whole library where the offered enzymes do not hold it (BsmAI cuts outside its site and leaves a 5 prime overhang, so it qualifies as a Golden Gate enzyme, and is not offered), blanks aside', () => {
    // review layer D, finding ggt-18: the title cited "49 such names"; counted on 27.11.2026 there are 84 qualifying names the list does not offer (99 qualify of 188 Type IIS names, 16 are offered),
    // and the count moves with the enzyme library, so no number stands here. What is pinned is the one case: its cut and its absence from the list.
    const e = resolveEnzyme('  BsmAI ')
    expect(e?.name).toBe('BsmAI')
    expect(e?.site).toBe('gtctc')
    expect([e?.topSnipOffset, e?.bottomSnipOffset]).toEqual([6, 10]) // GTCTC(N)1/(N)5: the top strand is cut 1 base behind the 5 base site, the bottom strand 5: a 4 base 5 prime overhang
    expect(systemEnzymeOptions().map((o) => o.name)).not.toContain('BsmAI')
  })

  it('is found under the name typed where it is an alias: the definition is the canonical enzyme\'s, the name is the one typed', () => {
    const paqci = resolveEnzyme('PaqCI')!
    const aari = resolveEnzyme('AarI')!
    expect(paqci.name).toBe('PaqCI')
    expect(aari.name).toBe('AarI')
    expect(paqci.site).toBe(aari.site)
    expect(paqci.topSnipOffset).toBe(aari.topSnipOffset)
  })

  it('is looked for among the enzymes of the user first, by name and by any of the aliases', () => {
    own(spec('MyEnz', 'ggtctc', 7, 11, ['Zeta', 'Eta']))
    expect(resolveEnzyme('myenz')?.name).toBe('MyEnz')
    expect(resolveEnzyme('Zeta')?.name).toBe('Zeta')
    expect(resolveEnzyme('eta')?.name).toBe('eta') // the second alias, not only a name that all aliases share
    expect(resolveEnzyme('eta')?.site).toBe('ggtctc')
  })

  it('finds an enzyme of the user under a name that a shipped enzyme has as well: the one of the user', () => {
    own(spec('BsaI', 'cgtctc', 7, 11))
    expect(resolveEnzyme('BsaI')?.site).toBe('cgtctc')
  })
})
