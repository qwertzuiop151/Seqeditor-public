// The Gibson planner on synthetic constructs: overlaps carried by one primer, the lab's G/C rules, staging that rescues a
// repeated junction, and the verdict of the simulation.
import { describe, expect, it } from 'vitest'
import { planGibson } from './gibsonPlan'
import { isFailure, type CloningPart } from './cloningTypes'
import { randomDna } from './cloningTestSequences'
import { revComp } from '../../util/dna'
import { gcCount } from '../../util/dna'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed) })

describe('Gibson planner', () => {
  it('joins four parts in one pot: one overlap per junction on one primer, G/C and uniqueness as the lab asks, product equals the construct', () => {
    const parts = [part('P1', 500, 11), part('P2', 700, 12), part('P3', 400, 13), part('P4', 900, 14)]
    const plan = planGibson(parts)
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.junctions).toHaveLength(4)
    for (const j of plan.junctions) {
      expect(j.kind).toBe('overlap')
      expect(gcCount(j.sequence)).toBeGreaterThanOrEqual(10)
      expect(j.sequence.length).toBeGreaterThanOrEqual(20)
    }
    // exactly one primer of each junction carries its overlap as its tail (forward: the overlap itself; reverse: its reverse complement)
    for (const j of plan.junctions) {
      const carriers = plan.primers.filter((p) => p.tail.includes(j.sequence) || p.tail.includes(revComp(j.sequence)))
      expect(carriers).toHaveLength(1)
    }
    for (const p of plan.primers) {
      expect(p.annealingGc).toBeGreaterThanOrEqual(10)
      expect(p.clampGc).toBeGreaterThanOrEqual(3)
      expect(p.sequence.length).toBeLessThanOrEqual(120)
    }
  })

  it('a repeat at a junction that no overlap length can make unique is rescued by joining that pair first', () => {
    // P1 ends in a 70-mer that P3 starts with, and P2 starts with a 70-mer that P4 starts with: at the junction P1|P2 both sides are
    // repeats, so no overlap up to 60 nt is unique on the whole circle; inside the arc P1 + P2 each of them occurs once
    const r1 = randomDna(70, 98)
    const r2 = randomDna(70, 99)
    const parts = [part('P1', 600, 21), part('P2', 600, 22), part('P3', 600, 23), part('P4', 600, 24)]
    parts[0].sequence = parts[0].sequence.slice(0, -70) + r1
    parts[2].sequence = r1 + parts[2].sequence.slice(70)
    parts[1].sequence = r2 + parts[1].sequence.slice(70)
    parts[3].sequence = r2 + parts[3].sequence.slice(70)
    const one = planGibson(parts, { stages: 'single' })
    expect('failed' in one || one.verification.circleEqualsTarget === false).toBe(true)
    const staged = planGibson(parts)
    if (isFailure(staged)) throw new Error(staged.reason + ' | ' + staged.details.join(' | '))
    expect(staged.verification.circleEqualsTarget).toBe(true)
    expect(staged.stages.length).toBeGreaterThanOrEqual(2)
  })
})
