// Two parts share no base. A short part that an oligo carries in its tail (a TEV site after a presequence) can have a first base that equals the template base behind the oligo's own part: that base pairs by
// chance, and the junction line drew it "annealed" AND as the carried part's base (03.12.2026: "die zwei DNA-Stuecke koennen sich doch nicht dasselbe Nukleotid teilen, nur weil sie zufaellig auf das eine
// anfangen, was das andere endet"). The annealed bar stops where the oligo's own part stops; the carried part is drawn whole. The rule is `pairedBasesOfTheOwnPart`; it is checked on handmade stretches and on plans
// whose template is made to match by chance (compared by the positions of the bars, not by the planner's own bookkeeping, a project rule).
import { describe, expect, it } from 'vitest'
import { bindingLengths, pairedBases, pairedBasesOfTheOwnPart } from './cloningViewModel'
import { junctionLine } from './junctionLine'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

describe('pairedBasesOfTheOwnPart', () => {
  it('takes the base of another part back out of the pairing: the oligo pairs 44, not 45', () => {
    expect(pairedBasesOfTheOwnPart(45, 44, 'mito', () => 'TEV')).toBe(44)
  })

  it('keeps the bases of the own part that pair (a window of the junction inside that part) and stops at the first base of another part, whatever matches beyond it', () => {
    expect(pairedBasesOfTheOwnPart(45, 44, 'mito', () => 'mito')).toBe(45)
    expect(pairedBasesOfTheOwnPart(33, 30, 'own', (e) => (e < 2 ? 'own' : 'other'))).toBe(32)
    // the base beside the annealing part is another part's; the next one matching again is no longer the oligo's own pairing
    expect(pairedBasesOfTheOwnPart(22, 20, 'own', (e) => (e === 0 ? 'other' : 'own'))).toBe(20)
  })

  it('leaves the pairing as it is where no part says, and where nothing pairs beyond the annealing part', () => {
    expect(pairedBasesOfTheOwnPart(45, 44, undefined, () => 'x')).toBe(45)
    expect(pairedBasesOfTheOwnPart(44, 44, 'mito', () => 'TEV')).toBe(44)
  })
})

describe('the junction line of a plan whose carried part starts with the base that follows the own part of the oligo in its template', () => {
  /** A, a carried part S of 21 bases and B: the template of A holds the first base of S behind A, the template of B the last base of S in front of B, so that either primer can pair one base into S by chance. */
  const build = (seed: number) => {
    const S = randomDna(21, seed + 900, ALL_SITES)
    const A = randomDna(500, seed, ALL_SITES)
    const B = randomDna(500, seed + 400, ALL_SITES)
    const parts: CloningPart[] = [
      { id: 'A', name: 'A', sequence: A, template: { sequence: A + S[0] + randomDna(300, seed + 5, ALL_SITES), circular: false, start: 0 } },
      { id: 'S', name: 'S', sequence: S },
      { id: 'B', name: 'B', sequence: B, template: { sequence: randomDna(300, seed + 7, ALL_SITES) + S[S.length - 1] + B, circular: false, start: 301 } },
    ]
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    return isFailure(plan) ? null : { parts, plan }
  }

  it('draws no base both "annealed" and as the base of a named part, and has such a base to draw in some plan (otherwise this proves nothing)', () => {
    let byChance = 0
    let checked = 0
    for (let seed = 1; seed <= 40; seed++) {
      const made = build(seed)
      if (!made) continue
      const { plan, parts } = made
      const binding = bindingLengths(plan, planTemplates(plan, parts))
      // a tail base of an oligo that pairs with the template by the measure of the binding length: the situation the rule is about
      for (const p of plan.primers) if (pairedBases(binding, p) > p.annealing.length) byChance++
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) continue
        checked++
        const features = Object.values(r.line.features)
        for (const a of features.filter((f) => f.name === 'annealed')) {
          for (const t of features.filter((f) => f.strand === a.strand && f.type === 'misc_feature' && /^.+, \d+ nt$/.test(f.name))) {
            expect(a.end < t.start || a.start > t.end, `seed ${seed}: "${t.name}" (${t.start}-${t.end}) and "annealed" (${a.start}-${a.end}) share a base`).toBe(true)
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0)
    expect(byChance).toBeGreaterThan(0)
  })
})
