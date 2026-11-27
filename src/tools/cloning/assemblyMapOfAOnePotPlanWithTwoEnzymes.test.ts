// The assembly map of a one-pot plan whose tube holds TWO enzymes: the recognition sites and the overhangs they leave are drawn, each named by the enzyme whose site it
// is, and the bases a primer ADDS to a part (clamp, site, spacer) are told apart from the part's own bases (its overhang window) by the enzyme of the junction each end
// builds. Whole-app review stage 2, cui1-01 (= cui2-01, cc1b-07, cc2-05): the tube's two names were read as one enzyme that does not exist, so no site and no overhang
// bar was drawn and the overhang bases of the part were called "added" (15 nt where 11 are).
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { planCloning } from './planCloning'
import { assemblyMapOfPlan, ASSEMBLY_MAP_SPACER, type AssemblyMap } from './assemblyMap'
import { enzymeGeometry } from './enzymeGeometry'
import { isFailure, type CloningPlan } from './cloningTypes'

const part = (name: string, len: number, seed: number) => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
const parts = () => [part('P1', 600, 41), part('P2', 500, 42), part('P3', 700, 43), part('P4', 800, 44)]
// the recognition sites as the enzymes have them (BbsI is BpiI)
const SITE: Record<string, string> = { BsaI: 'GGTCTC', BbsI: 'GAAGAC' }

const mod = (a: number, n: number) => ((a % n) + n) % n
const countIn = (hay: string, needle: string) => {
  let n = 0
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n++
  return n
}

/** Where each product stands on the map: in plan order, each followed by the spacer. */
function offsetOf(plan: CloningPlan, amplicon: CloningPlan['amplicons'][number]): number {
  let o = 0
  for (const x of plan.amplicons) {
    if (x === amplicon) return o
    o += x.length + ASSEMBLY_MAP_SPACER
  }
  return -1
}

/**
 * What the bars called "added" must hold at the two ends of a product, worked out from the plan's junctions and parts and not from the map: the clamp, the recognition
 * site and the spacer of the enzyme of the junction that end builds, plus the bases of that junction's window that lie in the NEIGHBOUR (the window starts before the part,
 * or ends behind it). The part's own overhang bases are the part's own.
 */
function expectedAdded(plan: CloningPlan, a: CloningPlan['amplicons'][number]): { left: number; right: number } {
  const span = plan.parts.find((p) => p.id === a.moleculeId)!
  const n = plan.target.length
  const at = plan.parts.indexOf(span)
  const before = plan.parts[mod(at - 1, plan.parts.length)]
  const after = plan.parts[mod(at + 1, plan.parts.length)]
  const left = plan.junctions.find((j) => j.leftPart === before.name && j.rightPart === span.name)!
  const right = plan.junctions.find((j) => j.leftPart === span.name && j.rightPart === after.name)!
  const gl = enzymeGeometry(left.enzyme!)!
  const gr = enzymeGeometry(right.enzyme!)!
  // the window's start relative to the part's first base (the gap round the circle is shared half and half)
  const rel = (g: number) => {
    const r = mod(g - span.start, n)
    return r > span.length + Math.floor((n - span.length) / 2) ? r - n : r
  }
  const relLeft = rel(left.start)
  const windowEnd = rel(right.start) + gr.overhangLen
  return {
    left: gl.clampF.length + gl.site.length + gl.spacerF.length + (relLeft < 0 ? -relLeft : 0),
    right: gr.clampR.length + gr.site.length + gr.spacerR.length + (windowEnd > span.length ? windowEnd - span.length : 0),
  }
}

function addedOnMap(map: AssemblyMap, plan: CloningPlan, a: CloningPlan['amplicons'][number]): { left: number; right: number } {
  const o = offsetOf(plan, a)
  const left = map.features.find((f) => f.name.endsWith('nt added') && f.start === o)
  const right = map.features.find((f) => f.name.endsWith('nt added') && f.end === o + a.length - 1)
  return { left: left ? left.end - left.start + 1 : 0, right: right ? right.end - right.start + 1 : 0 }
}

const siteBars = (map: AssemblyMap) => map.features.filter((f) => f.name.endsWith(' site'))
const overhangBars = (map: AssemblyMap) => map.features.filter((f) => f.name.endsWith(' overhang'))

describe('the assembly map of a Type IIS plan', () => {
  it('control, one enzyme: a bar for every site and every overhang, and the "added" bars equal the independent expectation at all 8 ends', () => {
    const plan = planCloning(parts(), { chemistry: 'typeIIS', typeIIS: { stages: 'single', enzymes: ['BsaI'] } })
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    const map = assemblyMapOfPlan(plan, 'single')
    const sites = plan.amplicons.reduce((n, a) => n + countIn(a.sequence, SITE.BsaI) + countIn(a.sequence, revComp(SITE.BsaI)), 0)
    expect(sites).toBe(8)
    expect(siteBars(map)).toHaveLength(sites)
    expect(overhangBars(map)).toHaveLength(sites)
    for (const a of plan.amplicons) expect(addedOnMap(map, plan, a), a.name).toEqual(expectedAdded(plan, a))
  })

  describe('with two enzymes in one tube', () => {
    const plan = planCloning(parts(), { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot', enzymes: ['BsaI', 'BbsI'], candidates: false } })

    it('is the situation under test: the tube holds both enzymes, the plan is clean, and the junctions are cut by both', () => {
      expect(isFailure(plan)).toBe(false)
      if (isFailure(plan)) return
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.verification.problems).toEqual([])
      expect(new Set(plan.junctions.map((j) => j.enzyme))).toEqual(new Set(['BsaI', 'BbsI']))
      expect(plan.amplicons.every((a) => (a.enzyme ?? '').includes(' + '))).toBe(true)
    })

    it('draws a bar for every recognition site of either enzyme, named by the enzyme whose site it is, over exactly the site\'s bases', () => {
      if (isFailure(plan)) throw new Error(plan.reason)
      const map = assemblyMapOfPlan(plan, 'one pot')
      const expected = plan.amplicons.reduce((n, a) => n + Object.values(SITE).reduce((m, site) => m + countIn(a.sequence, site) + countIn(a.sequence, revComp(site)), 0), 0)
      expect(expected).toBe(8)
      const bars = siteBars(map)
      expect(bars).toHaveLength(expected)
      for (const bar of bars) {
        const enzyme = bar.name.replace(/ site$/, '')
        expect(Object.keys(SITE), bar.name).toContain(enzyme)
        const bases = map.sequence.slice(bar.start, bar.end + 1)
        expect(bases, bar.name).toBe(bar.strand === 1 ? SITE[enzyme] : revComp(SITE[enzyme]))
      }
      // both enzymes are in the map
      expect(new Set(bars.map((b) => b.name))).toEqual(new Set(['BsaI site', 'BbsI site']))
    })

    it('draws an overhang bar for every site, over the overhang bases, which are one of the plan\'s junction overhangs', () => {
      if (isFailure(plan)) throw new Error(plan.reason)
      const map = assemblyMapOfPlan(plan, 'one pot')
      const bars = overhangBars(map)
      expect(bars).toHaveLength(8) // as many as there are sites (counted in the test above)
      const overhangs = new Set(plan.junctions.flatMap((j) => [j.sequence, revComp(j.sequence)]))
      for (const bar of bars) {
        const bases = map.sequence.slice(bar.start, bar.end + 1)
        expect(bar.name).toBe(`${bases} overhang`)
        expect(overhangs.has(bases), bar.name).toBe(true)
      }
    })

    it('calls "added" only what the primer put there: clamp, site, spacer, and the window bases of the neighbour; at every end', () => {
      if (isFailure(plan)) throw new Error(plan.reason)
      const map = assemblyMapOfPlan(plan, 'one pot')
      for (const a of plan.amplicons) expect(addedOnMap(map, plan, a), `${a.name} (${a.enzyme})`).toEqual(expectedAdded(plan, a))
    })
  })
})
