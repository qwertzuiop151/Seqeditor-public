// What the Custom cloning window does between its oligo tables and the Gibson planner, without React (cloningViewModel.ts planInputOf, then planCloning as the planning job runs it): the case reported
// on 29.11.2026 on synthetic bases. Two parts of one circular construct, as the window holds them: a feature (part 1) and a longer stretch that contains it (part 2). The oligo list holds the two
// oligos that amplify part 2 exactly, and next to them two that anneal at its ends without being the plain primers (one starts before the part, one lies just past its last base). Method Gibson,
// Steps Automatic. Until then the plan numbered four new primers.
import { describe, expect, it } from 'vitest'
import { planInputOf } from './cloningViewModel'
import { planCloning } from './planCloning'
import { isFailure } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'
import { randomDna } from './cloningTestSequences'
import { revComp } from '../../util/dna'

const source = randomDna(3000, 81, [], 0.55)
const at = (name: string, from: number, to: number): AssemblyPart => ({ id: name, name, sequence: source.slice(from, to), source: `construct: ${from + 1}-${to}`, template: { sequence: source, circular: true, start: from } })
const parts = [at('feature', 700, 1400), at('stretch', 600, 2000)]
const oligos = [
  { name: 'oStart', sequence: source.slice(600, 636) }, // exactly the first bases of the stretch
  { name: 'oEnd', sequence: revComp(source.slice(1980, 2000)) }, // exactly the last bases of the stretch
  { name: 'oEarly', sequence: source.slice(590, 630) }, // starts 10 bases before the stretch
  { name: 'oPast', sequence: revComp(source.slice(2002, 2022)) }, // lies just past its last base
]

describe('the window hands the oligos of the tables to the planners', () => {
  const input = planInputOf(parts, oligos)

  it('the outer primer of a chain (Type IIS) and the plain primer of an end (Gibson) are two readings, and a part that no oligo is at has neither', () => {
    const stretch = input[1]
    expect([stretch.plainForwardName, stretch.plainReverseName]).toEqual(['oStart', 'oEnd'])
    // the pick the outer primer of a chain takes is another oligo: the one nearest to the edge, which lies past it
    expect(stretch.fixedReverseName).toBe('oPast')
    expect(input[0].plainForward).toBeUndefined()
    expect(input[0].plainReverse).toBeUndefined()
  })

  it('a Gibson plan of the two parts takes the two oligos as the primers of the stretch, under their own names, and designs the other two', () => {
    const plan = planCloning(input, { chemistry: 'gibson', gibson: { stages: 'auto' } })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.primers.filter((p) => p.existing).map((p) => [p.name, p.direction, p.template])).toEqual([
      ['oStart', 'forward', 'stretch'],
      ['oEnd', 'reverse', 'stretch'],
    ])
    expect(plan.primers.filter((p) => !p.existing).map((p) => [p.name, p.template])).toEqual([
      ['Primer 1', 'feature'],
      ['Primer 2', 'feature'],
    ])
    // the PCR of the stretch is the stretch itself: 1,400 bp
    expect(plan.amplicons.find((a) => a.name === 'stretch')?.length).toBe(1400)
    expect(plan.stages[0].reactions[0].text).toBe('feature: Primer 1 + Primer 2; stretch: oStart + oEnd')
  })

  it('without oligo tables the plan numbers four new primers, as before', () => {
    const plan = planCloning(planInputOf(parts, []), { chemistry: 'gibson', gibson: { stages: 'auto' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.primers.map((p) => p.name)).toEqual(['Primer 1', 'Primer 2', 'Primer 3', 'Primer 4'])
    expect(plan.primers.some((p) => p.existing)).toBe(false)
  })
})
