// FB-39 — unit tests for the PURE cut-site filter resolution (the drift-risky part: mapping the
// enzyme filter's individual + special-group values onto a pre-computed cutsitesByName map,
// mirroring OVE's filteredCutsitesSelector). The getCutsitesFromSequence integration is exercised
// live; here we feed hand-built cut sites so no real enzyme defs are needed.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { enzymesToScan, resolveCutMarks } from './useCutsites'

const cut = (name: string, pos: number, isType2S = false) => ({
  topSnipPosition: pos,
  restrictionEnzyme: { name, isType2S },
})

const byName = {
  EcoRI: [cut('EcoRI', 10)], // single cutter
  BamHI: [cut('BamHI', 50), cut('BamHI', 200)], // double cutter
  BsaI: [cut('BsaI', 5, true), cut('BsaI', 300, true)], // Type IIS, double
}

describe('resolveCutMarks (FB-39 cut-site filter resolution)', () => {
  it('shows an individually-selected enzyme (case-insensitive)', () => {
    const m = resolveCutMarks(byName, ['ecori'])
    expect(m.map((x) => x.name)).toEqual(['EcoRI'])
    expect(m[0]).toMatchObject({ position: 10, cuts: 1 })
  })

  it('the single-cutters group shows only 1-cut enzymes', () => {
    expect(new Set(resolveCutMarks(byName, ['single']).map((x) => x.name))).toEqual(new Set(['EcoRI']))
  })

  it('the double-cutters group shows only 2-cut enzymes', () => {
    expect(new Set(resolveCutMarks(byName, ['double']).map((x) => x.name))).toEqual(new Set(['BamHI', 'BsaI']))
  })

  it('the type2s group shows only Type IIS enzymes', () => {
    expect(new Set(resolveCutMarks(byName, ['type2s']).map((x) => x.name))).toEqual(new Set(['BsaI']))
  })

  it('merges selections and orders every mark by cut position', () => {
    expect(resolveCutMarks(byName, ['ecori', 'bamhi']).map((x) => x.position)).toEqual([10, 50, 200])
  })

  it('an empty selection shows no cut sites', () => {
    expect(resolveCutMarks(byName, [])).toEqual([])
  })
})

// CR-4 / CR-5 (sweep 2026-09-27). The hook cannot be mounted here (node environment), so the two
// rules are pinned on the source: the enzyme set must come from the SUBSCRIBING hook (a custom
// enzyme created a moment ago has to reach Circular/Linear the way it reaches the Sequence Map),
// and the expensive scan must not be keyed on the filter (ticking an enzyme only re-selects).
describe('useCutsites wiring', () => {
  const src = readFileSync(resolve(__dirname, 'useCutsites.ts'), 'utf8')

  it('reads the enzyme set through useEnzymeDefs, never getCustomEnzymes() inline', () => {
    expect(src).toMatch(/useEnzymeDefs\(\)/)
    expect(src).not.toMatch(/getCustomEnzymes\(/)
  })

  // REVERSED for issue #148: the scan used to cover the whole enzyme universe so that
  // ticking only re-selected. On the 155 943 bp tobacco plastid genome that made EVERY keystroke
  // rescan 353 enzymes (~300 ms here, as much again in OVE). The scan now covers only what the
  // filter needs (`enzymesToScan`), so it is keyed on that set and no longer on the whole universe.
  it('the cut-site scan covers the enzymes the filter needs, not the universe', () => {
    const scan = src.match(/computeCutsitesByName\(sequence[^]*?\[([^\]]*)\]/)
    expect(scan, 'scan memo not found').not.toBeNull()
    expect(scan![1]).toMatch(/scanDefs/)
    expect(scan![1]).not.toMatch(/enzymeDefs/)
    expect(src).toMatch(/enzymesToScan\(enzymeDefs/)
  })
})

describe('enzymesToScan (issue #148)', () => {
  const defs = [{ name: 'EcoRI' }, { name: 'BglII' }, { name: 'BsaI' }] as unknown as Parameters<typeof enzymesToScan>[0]
  it('plain names scan only those enzymes, case-insensitively', () => {
    expect(enzymesToScan(defs, ['bglii']).map((d) => d.name)).toEqual(['BglII'])
  })
  it('a special group needs the whole universe', () => {
    for (const v of ['single', 'double', 'triple', 'type2s']) expect(enzymesToScan(defs, ['bglii', v])).toBe(defs)
  })
  it('nothing wanted, or only the NONE sentinel, scans nothing', () => {
    expect(enzymesToScan(defs, [])).toEqual([])
    expect(enzymesToScan(defs, ['__none_selected__'])).toEqual([])
  })
})
