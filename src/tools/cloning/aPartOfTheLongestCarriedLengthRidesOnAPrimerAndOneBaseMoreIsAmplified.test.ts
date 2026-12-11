// The longest part that rides on the 5' tail of a neighbour's primer is MAX_CARRIED (70) bases: a part of exactly that length is carried (no PCR of its own), one base more is amplified; the
// same holds for a part that stands first or last in the list (it can only ride on one neighbour) and for the parts whose ends take no primer.
// Found by the mutation test of the Custom cloning core (stage 2, level D): moving the boundary by one base (a part of exactly 70 bases amplified, or refused in front of its host) was seen by
// no unit test.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { MAX_CARRIED, MAX_VARIANTS, canTakePrimers, carriedVariants, primerObstacles, unprimableButCarriable } from './carryParts'
import { randomDna, part } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'

describe('a part of the longest carried length', () => {
  const where = { 'in the middle': (x: CloningPart) => [part('A', 600, 1), x, part('B', 600, 3), part('C', 600, 4)], 'first in the list': (x: CloningPart) => [x, part('A', 600, 1), part('B', 600, 3), part('C', 600, 4)], 'last in the list': (x: CloningPart) => [part('A', 600, 1), part('B', 600, 3), part('C', 600, 4), x] }
  const carriedOf = (place: keyof typeof where, len: number, chemistry: 'typeIIS' | 'gibson') => {
    // the part is A/T only: its ends take no primer (no length has the G/C and none reaches the melting temperature of the standard annealing part, a project rule), so that it is carried whenever it can be; a part with
    // ends a primer can anneal to is amplified, as every part is, and says nothing about the length that may ride on a primer
    const plan = planCloning(where[place](part('X', len, 2, 0)), { chemistry, typeIIS: { stages: 'single' }, gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    const x = plan.parts.flatMap((p) => p.members ?? []).find((m) => m.id === 'X')
    return { carried: x?.carried, amplicons: plan.amplicons.length }
  }

  // (a Gibson overlap at the junction before a first part rides on the same primer as the part: 32 + 70 + 20 nt are over the limit of 120, so there a part of 70 bases is amplified)
  const cases = [['typeIIS', 'in the middle'], ['typeIIS', 'first in the list'], ['typeIIS', 'last in the list'], ['gibson', 'in the middle'], ['gibson', 'last in the list']] as const
  for (const [chemistry, place] of cases) {
    it(`${chemistry}, ${place}: 70 bases ride on a primer, 71 are amplified`, () => {
      expect(carriedOf(place, 70, chemistry)).toEqual({ carried: true, amplicons: 3 })
      expect(carriedOf(place, 71, chemistry)).toEqual({ carried: false, amplicons: 4 })
    })
  }
})

describe('a part whose ends take no primer', () => {
  it('the longest carried part is 70 bases: an oligo is 120 nt at most and the tail shares it with the annealing part, the clamp and the site', () => {
    expect(MAX_CARRIED).toBe(70)
  })

  it('is carried up to 70 bases and not beyond', () => {
    const atRich = (len: number) => part('rbs', len, 4, 0.1)
    const gene = part('gene', 300, 6)
    expect([...unprimableButCarriable([atRich(70), gene], new Set())]).toEqual(['rbs'])
    expect([...unprimableButCarriable([atRich(71), gene], new Set())]).toEqual([])
  })

  it('a part whose ONE end takes no primer is carried too: both ends have to take one for a part to be amplified', () => {
    // twelve G/C bases at the start and nothing but A and T behind them: a primer from the start has no G/C in its 3' clamp, a primer from the end reads back to the G/C
    const oneEnd: CloningPart = { id: 'one', name: 'one', sequence: randomDna(12, 21, [], 1) + randomDna(48, 22, [], 0) }
    expect(canTakePrimers(oneEnd)).toBe(false)
    expect([...unprimableButCarriable([oneEnd, part('gene', 300, 6)], new Set())]).toEqual(['one'])
  })

  it('names the start inside the reach where a primer first fits: a start AT the reach is still looked at', () => {
    // six G/C bases are the only annealing part the rules allow (one length), and they begin four bases into the part: reach 4 finds them, reach 3 does not
    const rules = { ...DEFAULT_RULES, minAnnealLen: 6, minAnnealGc: 6, clampGc: 1, maxPrimerLen: 31 }
    const p: CloningPart = { id: 'p', name: 'p', sequence: 'AAAAGGCCGG' }
    expect(primerObstacles(p, rules, 4).forward).toBeUndefined()
    expect(primerObstacles(p, rules, 3).forward).toMatch(/G\/C/)
  })
})

describe('the ways to hand short parts to their neighbours', () => {
  it('a part of exactly 70 bases is offered to each host it can ride on, in front of the one behind it and behind the one before it; one of 71 to none', () => {
    const ways = (len: number, list: (x: CloningPart) => CloningPart[]) => {
      const v = carriedVariants(list(part('X', len, 2)), new Set(['X']))
      return typeof v === 'string' ? v : v.map((w) => w.carriedBy.map((c) => `${c.part}->${c.host}`).join())
    }
    const between = (x: CloningPart) => [part('A', 300, 1), x, part('B', 300, 3), part('C', 300, 4)]
    const first = (x: CloningPart) => [x, part('A', 300, 1), part('B', 300, 3)]
    const last = (x: CloningPart) => [part('A', 300, 1), part('B', 300, 3), x]
    expect(ways(70, between)).toEqual(['X->B', 'X->A'])
    expect(ways(70, first)).toEqual(['X->A'])
    expect(ways(70, last)).toEqual(['X->B'])
    for (const list of [between, first, last]) expect(typeof ways(71, list)).toBe('string')
  })

  it('are planned up to MAX_VARIANTS and no further', () => {
    // six short parts, each between two hosts: each goes left or right, 2^6 = 64 ways
    const list: CloningPart[] = []
    for (let i = 0; i < 7; i++) {
      list.push(part(`H${i}`, 300, 10 + i))
      if (i < 6) list.push(part(`s${i}`, 20, 30 + i))
    }
    const v = carriedVariants(list, new Set(list.filter((p) => p.id.startsWith('s')).map((p) => p.id)))
    if (typeof v === 'string') throw new Error(v)
    expect(v).toHaveLength(MAX_VARIANTS)
  })
})
