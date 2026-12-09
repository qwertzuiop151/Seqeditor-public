// A family of Gibson constructs (familyPlan.ts): parts that stay carry no tail toward a part that changes, so that their primers are the same oligos in every member and are ordered once. The expected
// primers are read off the SEQUENCES of the parts (a plain primer is the part's own first bases, or the reverse complement of its last ones), not off the plans' own bookkeeping; a plan is also run
// through the simulation of the planner (isClean), which is the planner's own check that the pieces make the construct.
import { describe, expect, it } from 'vitest'
import { distinctOligos, planFamily, type FamilyMember, type FamilyPlan } from './familyPlan'
import { isClean } from './planPreference'
import { randomDna, rc } from './cloningTestSequences'
import type { CloningPart, CloningPlan } from './cloningTypes'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed) })
const V = part('Vector', 3000, 901)
const P1 = part('Part1', 600, 902)
const P3 = part('Part3', 700, 903)
const module2 = (n: number): CloningPart[] => Array.from({ length: n }, (_, i) => part(`Module2${String.fromCharCode(97 + i)}`, 450 + 70 * i, 910 + i))
const gibson = { chemistry: 'gibson' as const }
const member = (name: string, parts: CloningPart[], options: FamilyMember['options'] = gibson): FamilyMember => ({ name, parts, options })
const plansOf = (f: FamilyPlan): CloningPlan[] => f.members.map((m) => {
  if ('failed' in m.plan) throw new Error(`${m.name} has no plan: ${m.plan.reason}`)
  return m.plan
})
const oligosOf = (plan: CloningPlan): string[] => plan.primers.map((p) => p.sequence.toUpperCase())
/** A plain forward primer of a part is its own first bases and nothing else; a plain reverse primer is the reverse complement of its last bases and nothing else (at least 18 bases: it primes a PCR by itself). */
const plainForwardOf = (p: CloningPart, plan: CloningPlan) => oligosOf(plan).filter((o) => o.length >= 18 && p.sequence.startsWith(o))
const plainReverseOf = (p: CloningPart, plan: CloningPlan) => oligosOf(plan).filter((o) => o.length >= 18 && rc(p.sequence).startsWith(o))
/** The oligos that prime on a part: those whose last 18 bases lie in the part (a forward primer) or in its reverse complement (a reverse primer). Read off the sequences, not off the plan. */
const primersOfPart = (p: CloningPart, plan: CloningPlan): string[] =>
  oligosOf(plan)
    .filter((o) => p.sequence.includes(o.slice(-18)) || rc(p.sequence).includes(o.slice(-18)))
    .sort()
/**
 * Whether the oligo is a tail that reads the neighbour followed by an annealing part that reads the module. Forward primer of the module after `neighbour`: some k of 18 or more with the oligo ending in the first
 * k bases of the module and the rest (20 bases or more) being the last bases of the neighbour. Reverse primer of the module before `neighbour`: the oligo ends in the reverse complement of the last k bases of the module
 * and the rest is the reverse complement of the first bases of the neighbour.
 */
function carriesNeighbourThenAnneals(oligo: string, neighbour: string, module: string, direction: 'forward' | 'reverse'): boolean {
  for (let k = 18; k < oligo.length; k++) {
    const tail = oligo.slice(0, oligo.length - k)
    if (tail.length < 20) break
    if (direction === 'forward' ? oligo.endsWith(module.slice(0, k)) && neighbour.endsWith(tail) : oligo.endsWith(rc(module.slice(-k))) && neighbour.startsWith(rc(tail))) return true
  }
  return false
}

describe('a family of constructs that changes one module at a time', () => {
  it('needs two oligos for each variant plus six that every member shares, and the parts that stay have the same plain primer toward the module in every member', { timeout: 120_000 }, () => {
    const N = 3
    const variants = module2(N)
    const family = planFamily(variants.map((m, i) => member(`Construct ${i + 1}`, [P1, m, P3, V])))
    const plans = plansOf(family)
    expect(plans.every(isClean)).toBe(true)
    // 2 oligos per variant plus the two primers of each of Part1, Part3 and the vector
    expect(family.counts.family).toBe(2 * N + 6)
    expect(family.counts.sharedByAll).toBe(6)
    expect(family.counts.family).toBeLessThanOrEqual(family.counts.alone)
    // Part1 toward the module (its end) and Part3 toward the module (its start): a plain primer, the same oligo in every member
    const p1End = plans.map((p) => plainReverseOf(P1, p))
    const p3Start = plans.map((p) => plainForwardOf(P3, p))
    for (const found of [...p1End, ...p3Start]) expect(found.length).toBeGreaterThan(0)
    expect(p1End.every((f) => f.some((o) => p1End[0].includes(o)))).toBe(true)
    expect(p3Start.every((f) => f.some((o) => p3Start[0].includes(o)))).toBe(true)
    // the primers of the module carry the neighbours' bases: the forward primer is the last bases of Part1 (20 or more) followed by the first bases of the module, the reverse primer is the reverse
    // complement of the first bases of Part3 (20 or more) followed by the reverse complement of the last bases of the module
    plans.forEach((plan, i) => {
      const o = oligosOf(plan)
      expect(o.some((s) => carriesNeighbourThenAnneals(s, P1.sequence, variants[i].sequence, 'forward')), `forward primer of ${variants[i].name}`).toBe(true)
      expect(o.some((s) => carriesNeighbourThenAnneals(s, P3.sequence, variants[i].sequence, 'reverse')), `reverse primer of ${variants[i].name}`).toBe(true)
    })
    // the oligos the family lists are the oligos of the plans, each with the members that use it
    expect(new Set(family.oligos.map((o) => o.sequence))).toEqual(new Set(distinctOligos(plans).keys()))
    // every part that stays is primed by the same two oligos in every member
    for (const stays of [P1, P3, V]) {
      expect(primersOfPart(stays, plans[0]), stays.name).toHaveLength(2)
      for (const plan of plans) expect(primersOfPart(stays, plan), stays.name).toEqual(primersOfPart(stays, plans[0]))
    }
  })

  it('Type IIS needs the same count: the overhang windows of the junctions next to the module are read inside the parts that stay', { timeout: 120_000 }, () => {
    // no BsaI site in any part, so that the single enzyme can join them. These are the parts of the first measurement (dev/cloning/family-of-assemblies-primer-count-by-overlap-side-and-overhang-window-probe.mjs):
    // planned one by one, the four members need 21 oligos and only one of them is the same in every member
    const iisPart = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ['GGTCTC']) })
    const stay = [iisPart('Vector', 3000, 101), iisPart('Part1', 600, 102), iisPart('Part3', 700, 103)]
    const N = 4
    const variants = Array.from({ length: N }, (_, i) => iisPart(`Module2${String.fromCharCode(97 + i)}`, 450 + 70 * i, 110 + i))
    const options: FamilyMember['options'] = { chemistry: 'typeIIS', typeIIS: { enzymes: ['BsaI'] } }
    const family = planFamily(variants.map((m, i) => member(`Construct ${i + 1}`, [stay[1], m, stay[2], stay[0]], options)))
    const plans = plansOf(family)
    expect(plans.every(isClean)).toBe(true)
    expect(family.counts.family).toBe(2 * N + 6)
    expect(family.counts.sharedByAll).toBe(6)
    expect(family.counts.alone).toBeGreaterThanOrEqual(family.counts.family + 5)
    expect(family.members.every((m) => m.together)).toBe(true)
    for (const stays of stay) {
      expect(primersOfPart(stays, plans[0]), stays.name).toHaveLength(2)
      for (const plan of plans) expect(primersOfPart(stays, plan), stays.name).toEqual(primersOfPart(stays, plans[0]))
    }
  })

  it('needs the same count for two modules that change in the members of a 2 x 2 family, because the part between them stays', { timeout: 180_000 }, () => {
    const P5 = part('Part5', 520, 904)
    const [a2, b2] = module2(2)
    const a4 = part('Module4a', 480, 920)
    const b4 = part('Module4b', 560, 921)
    const combos: [CloningPart, CloningPart][] = [[a2, a4], [b2, a4], [a2, b4], [b2, b4]]
    const family = planFamily(combos.map(([m2, m4], i) => member(`Construct ${i + 1}`, [P1, m2, P3, m4, P5, V])))
    expect(plansOf(family).every(isClean)).toBe(true)
    // the parts that stay (Part1, Part3, Part5, the vector) two primers each, the four variants two each
    expect(family.counts.family).toBe(4 * 2 + 4 * 2)
    expect(family.counts.family).toBeLessThanOrEqual(family.counts.alone)
  })

  it('keeps the side of an overlap the user chose, and plans the other members around it', { timeout: 120_000 }, () => {
    const variants = module2(3)
    // the user asks for the overlap after Part1 on the amplicon BEFORE the junction: Part1 carries the first bases of the module
    const chosen: FamilyMember['options'] = { chemistry: 'gibson', gibson: { overlapOn: { 0: 'left' } } }
    const family = planFamily(variants.map((m, i) => member(`Construct ${i + 1}`, [P1, m, P3, V], i === 0 ? chosen : gibson)))
    const plans = plansOf(family)
    expect(plans[0].junctions.find((j) => j.afterPart === 0)?.overlapOn).toBe('left')
    expect(plans.every(isClean)).toBe(true)
    // Part1 reads the module in the first member, so its primer there is not a plain primer
    expect(plainReverseOf(P1, plans[0])).toHaveLength(0)
    expect(family.counts.family).toBeLessThanOrEqual(family.counts.alone)
  })

  it('takes an oligo that exists already as the plain primer in every member', { timeout: 120_000 }, () => {
    const variants = module2(3)
    const owned = rc(P1.sequence).slice(0, 24)
    const P1owned: CloningPart = { ...P1, plainReverse: owned }
    const family = planFamily(variants.map((m, i) => member(`Construct ${i + 1}`, [P1owned, m, P3, V])))
    for (const plan of plansOf(family)) {
      const taken = plan.primers.find((p) => p.sequence.toUpperCase() === owned)
      expect(taken?.existing, 'the oligo of the lab is used as it is').toBe(true)
    }
  })

  it('leaves a family of one as it is, passes a member that has no plan through with its reason, and plans the others', { timeout: 120_000 }, () => {
    const [m] = module2(1)
    const one = planFamily([member('Only', [P1, m, P3, V])])
    expect(one.members[0].together).toBe(false)
    expect(one.counts.family).toBe(one.counts.alone)
    const withOneWithoutPlan = planFamily([member('Fine', [P1, m, P3, V]), member('One part', [P1]), member('Fine too', [P1, m, P3, V])])
    expect('failed' in withOneWithoutPlan.members[1].plan).toBe(true)
    expect('failed' in withOneWithoutPlan.members[0].plan).toBe(false)
    expect(withOneWithoutPlan.members[1].together).toBe(false)
  })
})
