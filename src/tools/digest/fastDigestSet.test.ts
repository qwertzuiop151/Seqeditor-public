// The digest planner searches the LAB'S OWN KIT (2026-07-27), not the 65 names the
// original DigestPrediction script curated. The trap this pins is not the count but the DOUBLES:
// the kit sheet names a tube twice when it has two names, and both names exist as separate entries
// in our enzyme universe with identical site and identical cut offsets. Searching over all of them
// lets the planner propose "AccI + XmiI" as a double digest — one bottle pipetted twice, presented
// as two enzymes. That is a wrong answer that reads like a good one.

import { describe, it, expect } from 'vitest'
import { fastDigestEnzymeDefs, FASTDIGEST_ALL } from './fastDigestSet'
import { labStockNumber } from '../../enzymes/labStockCatalog'

describe('the digest planner enzyme set', () => {
  const defs = fastDigestEnzymeDefs()

  it("is the whole kit, and bigger than the script's old selection", () => {
    // 103 tubes on the sheet; the planner used to see 65 names.
    expect(defs.length).toBeGreaterThan(FASTDIGEST_ALL.length)
    expect(defs.length).toBeGreaterThanOrEqual(95)
  })

  it('never contains two enzymes that cut identically', () => {
    const byCut = new Map<string, string[]>()
    for (const d of defs) {
      const key = `${d.site}|${d.topSnipOffset}|${d.bottomSnipOffset}`
      byCut.set(key, [...(byCut.get(key) ?? []), d.name])
    }
    const clashes = [...byCut.entries()].filter(([, names]) => names.length > 1)
    expect(clashes.map(([k, n]) => `${k}: ${n.join('+')}`)).toEqual([])
  })

  it('names one tube once — the pair that motivated the guard', () => {
    const names = new Set(defs.map((d) => d.name.toLowerCase()))
    // AccI and XmiI are tube #501. Exactly one of them may be in the search set.
    expect(labStockNumber('AccI')).toBe(labStockNumber('XmiI'))
    expect([...names].filter((n) => n === 'acci' || n === 'xmii')).toHaveLength(1)
    // Same for AgeI / BshTI (#549).
    expect([...names].filter((n) => n === 'agei' || n === 'bshti')).toHaveLength(1)
  })

  it('brings in enzymes the old 65-name list never proposed', () => {
    const names = new Set(defs.map((d) => d.name.toLowerCase()))
    const old = new Set(FASTDIGEST_ALL.map((n) => n.toLowerCase()))
    const added = [...names].filter((n) => !old.has(n))
    expect(added.length).toBeGreaterThan(20)
  })

  it('still honours an explicit list when one is given', () => {
    const only = fastDigestEnzymeDefs(['EcoRI', 'BamHI'])
    expect(only.map((d) => d.name).sort()).toEqual(['BamHI', 'EcoRI'])
  })

  it('gives every enzyme a real recognition site', () => {
    for (const d of defs) expect(d.site, d.name).toBeTruthy()
  })
})
