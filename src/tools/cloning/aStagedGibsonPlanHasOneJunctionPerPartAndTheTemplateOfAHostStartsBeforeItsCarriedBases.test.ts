// Two things the pydna gate saw and no unit test did (mutation test of the Custom cloning core, stage 2, level D): a chain of molecules that a Gibson tube joins is not closed (the staged plan of n
// parts has n junctions, not one more for every chain), and the template of a molecule that carries short parts in front of its part starts that many bases BEFORE the first base of the part.
import { describe, expect, it } from 'vitest'
import { planGibson } from './gibsonPlan'
import { partTpl, prepareParts } from './prepareParts'
import { partTemplates } from './planTubes'
import { randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed) })

describe('a staged Gibson plan', () => {
  it('has one junction per part, each part followed by one', () => {
    // the construct of gibsonPlan.test.ts that no single reaction can make: P1|P2 sit between two repeats
    const r1 = randomDna(70, 98)
    const r2 = randomDna(70, 99)
    const parts = [part('P1', 600, 21), part('P2', 600, 22), part('P3', 600, 23), part('P4', 600, 24)]
    parts[0].sequence = parts[0].sequence.slice(0, -70) + r1
    parts[2].sequence = r1 + parts[2].sequence.slice(70)
    parts[1].sequence = r2 + parts[1].sequence.slice(70)
    parts[3].sequence = r2 + parts[3].sequence.slice(70)
    const plan = planGibson(parts)
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.stages.length).toBeGreaterThanOrEqual(2)
    expect(plan.junctions).toHaveLength(parts.length)
    expect(plan.junctions.map((j) => j.afterPart).sort()).toEqual([0, 1, 2, 3])
  })
})

describe('the template of a part that carries a short part in front of it', () => {
  it('starts before the first base of the part by the length of the short part', () => {
    const source = randomDna(1000, 5)
    const short = randomDna(40, 6)
    const parts: CloningPart[] = [
      { id: 'A', name: 'A', sequence: source.slice(100, 400), template: { sequence: source, circular: true, start: 100 }, carriedLeft: [{ id: 's', name: 's', sequence: short }] },
      part('B', 300, 7),
    ]
    const prepared = prepareParts(parts)
    if ('failed' in prepared) throw new Error(prepared.reason)
    const t = partTpl(prepared, 0)
    expect(t.offset).toBe(100 - short.length)
    expect([t.lo, t.hi, t.length]).toEqual([short.length, short.length + 300, short.length + 300])
  })
})

describe('the template of a part that is a plain sequence (no source) and carries short parts on both sides', () => {
  it('is the part itself: the carried bases are in the primers, not on the template', () => {
    const a = randomDna(300, 8)
    const parts: CloningPart[] = [
      { id: 'A', name: 'A', sequence: a, carriedLeft: [{ id: 'l', name: 'l', sequence: randomDna(30, 9) }], carriedRight: [{ id: 'r', name: 'r', sequence: randomDna(25, 10) }] },
      part('B', 300, 11),
    ]
    const prepared = prepareParts(parts)
    if ('failed' in prepared) throw new Error(prepared.reason)
    expect(partTemplates(prepared).get('A')).toEqual({ seq: a, circular: false })
  })
})
