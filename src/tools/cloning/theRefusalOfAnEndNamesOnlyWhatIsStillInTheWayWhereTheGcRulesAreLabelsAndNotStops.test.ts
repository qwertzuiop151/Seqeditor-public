// The refusal of an end of a part names the condition that was actually checked. In the first pass the G/C rules are stops and the refusal names the ones a candidate misses. In the second pass
// (allowRuleMisses) they are labels: a candidate that misses them is taken, so the refusal that is left names only what is still in the way, a 3' end that is not unique, an overlap that is not unique. A repeat of
// 200 bp (AAT again and again) has no unique 3' end at all, so no setting of the G/C rules gives it a primer; the message used to say "fewer than 10 G/C" there and read as a rule that can be lowered (30.11.2026).
// The uniqueness is a label too in the LAST attempt of planCloning (allowSharedEnds, issues #243 and #240), so a plan no longer ends in this refusal; the annealing part of an end stays refused in the two passes
// before it, which is what the first describe pins.
import { describe, expect, it } from 'vitest'
import { chooseAnnealing, plainTpl, tplSlice } from './primerDesign'
import { chooseOverlap, circularPool } from './gibsonPlan'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'

const REPEAT_200 = 'AAT'.repeat(70).slice(0, 200)
const NOT_UNIQUE = 'its 3\u2032 end is not unique on the template'

describe('the annealing part of an end that no unique 3\u2032 end exists for', () => {
  const read = (n: number) => tplSlice(plainTpl(REPEAT_200), 0, n)

  it('names the G/C rules in the first pass, where they are stops', () => {
    const strict = chooseAnnealing(plainTpl(REPEAT_200), read, 0, DEFAULT_RULES)
    expect(strict.ok).toBe(false)
    expect(strict.ok ? '' : strict.reason).toBe('no annealing part of 20 to 120 nt passes (fewer than 10 G/C, and none melts at 54 °C like the standard part; fewer than 3 G/C in the last five nt)')
  })

  it('names only the 3\u2032 end in the second pass, where a miss of the G/C rules is a label and takes nothing away', () => {
    const soft = chooseAnnealing(plainTpl(REPEAT_200), read, 0, { ...DEFAULT_RULES, allowRuleMisses: true })
    expect(soft.ok).toBe(false)
    expect(soft.ok ? '' : soft.reason).toBe(`no annealing part of 20 to 120 nt passes (${NOT_UNIQUE})`)
  })
})

describe('the plan of a list with a repeat among its parts', () => {
  // Until 08.12.2026 (issues #243 and #240) a part with no unique 3' end at all was refused here, and the refusal named that and nothing of G/C. The last attempt of the planner now takes the best candidate
  // for such an end and labels the primer with the number of sites its 3' end matches; what still stops a part names what is still in the way.
  const list = (leader: CloningPart): CloningPart[] => [part('A', 600, 1), leader, part('B', 600, 3), part('C', 600, 4)]
  const planOfLeader = (leader: CloningPart) => planCloning(list(leader), { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })

  it('names the tiles, and nothing of G/C or of the 3\u2032 end, for a part made by overlap extension: its outer primers are labelled, and the tiles cannot be placed between primers that pair with the part more than once', () => {
    const plan = planOfLeader({ id: 'X', name: 'leader', sequence: REPEAT_200, madeBy: 'overlap' })
    if (!isFailure(plan)) throw new Error('expected no plan')
    expect(plan.reason).toBe('leader: an outer primer pairs with the part more than once, so the tiles cannot be placed between them')
    expect(plan.reason).not.toContain('G/C')
    expect(plan.reason).not.toContain(NOT_UNIQUE)
  })

  it('plans a part that no way was chosen for, with primers whose labels say that their 3\u2032 ends match many sites, and no refusal about its length', () => {
    const plan = planOfLeader({ id: 'X', name: 'leader', sequence: REPEAT_200 })
    if (isFailure(plan)) throw new Error(plan.reason)
    const ends = plan.primers.filter((p) => p.template === 'leader')
    expect(ends).toHaveLength(2)
    for (const p of ends) expect(p.warning).toMatch(/its 3\u2032 end matches (at least )?\d+ sites of the template \(last 12 nt, both strands\)/)
    expect(plan.primers.filter((p) => p.template !== 'leader').every((p) => !(p.warning ?? '').includes('sites of the template'))).toBe(true)
  })
})

describe('the overlap of a junction that no unique overlap exists for', () => {
  const target = 'AAT'.repeat(200)
  const left = { id: 'l', name: 'l', start: 0, length: 300 }
  const right = { id: 'r', name: 'r', start: 300, length: 300 }
  const pool = circularPool(target)

  it('names the missing unique overlap in the first pass, and the second pass makes the best possible overlap with its copies named (a requirement revised 10.12.2026: it was a refusal)', () => {
    expect(chooseOverlap(target, left, right, pool, DEFAULT_RULES)).toBe('no overlap at l | r (last bases of l: no unique overlap up to 60 nt; first bases of r: no unique overlap up to 60 nt)')
    const res = chooseOverlap(target, left, right, pool, { ...DEFAULT_RULES, allowRuleMisses: true })
    if (typeof res === 'string') throw new Error(res)
    expect(res.notes?.join(' ')).toMatch(/the overlap occurs \d+ times in the construct/)
    expect(res.weakOn).toEqual({ left: { kind: 'unique', upTo: 60 }, right: { kind: 'unique', upTo: 60 } })
  })
})
