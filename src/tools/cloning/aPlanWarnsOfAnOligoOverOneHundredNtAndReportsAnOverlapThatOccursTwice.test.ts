// The verdict of a plan at two exact limits (planTubes.ts buildPlanFromTubes): an oligo is warned about when it is OVER 100 nt (not at 100), and an overlap that occurs more than once in the joined
// molecule is reported with its count (twice is more than once). Found by the mutation test of the Custom cloning core (stage 2, level D): both limits moved by one were seen by no unit test.
// The reactions are made by hand here (a Gibson design with a pool that calls every overlap unique) so that what the planners avoid by their own rules can be put in front of the simulation.
import { describe, expect, it } from 'vitest'
import { designGibsonTube } from './gibsonPlan'
import { buildPlanFromTubes, type GibsonTube } from './planTubes'
import { partTpl, prepareParts } from './prepareParts'
import { ALL_SITES, plant, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, type CloningPart } from './cloningTypes'

const part = (id: string, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(500, seed, ALL_SITES) })
const plain = [part('P1', 1), part('P2', 2), part('P3', 3)]

/** The one-reaction Gibson design of the parts with every overlap taken as unique, and the plan the simulation makes of it. */
function designed(parts: CloningPart[]) {
  const prepared = prepareParts(parts)
  if ('failed' in prepared) throw new Error(prepared.reason)
  const molecules = prepared.spans.map((s) => ({ id: s.id, name: s.name, start: s.start, length: s.length }))
  const reasons: string[] = []
  const tube = designGibsonTube(prepared, 1, 'Tube A', molecules, parts.map((_, i) => partTpl(prepared, i)), true, Object.assign(() => 1, { near: undefined }), [], DEFAULT_RULES, null, reasons)
  if (!tube) throw new Error(`set-up: ${reasons.join(' | ')}`)
  return { prepared, tube }
}

describe('the warning about a long oligo', () => {
  const planWith = (length: number) => {
    const { prepared, tube } = designed(plain)
    const primers = tube.primers.map((pair, i) => (i === 0 ? { ...pair, forward: { ...pair.forward, sequence: 'A'.repeat(length) } } : pair))
    return buildPlanFromTubes(prepared, [{ ...tube, primers } as GibsonTube], [], [])
  }

  it('is made for an oligo of 101 nt and not for one of 100 nt', () => {
    expect(planWith(100).warnings.filter((w) => /nt \(over 100\)/.test(w))).toEqual([])
    expect(planWith(101).warnings.filter((w) => /nt \(over 100\)/.test(w))).toEqual(['Primer 1 is 101 nt (over 100)'])
  })
})

describe('an overlap that occurs in the joined molecule more than once', () => {
  it('is reported when it occurs twice, with its count', () => {
    const first = designed(plain)
    expect(buildPlanFromTubes(first.prepared, [first.tube], [], []).verification.problems.filter((p) => /occurs \d+ times in the joined molecule/.test(p))).toEqual([])
    const overlap = buildPlanFromTubes(first.prepared, [first.tube], [], []).junctions.find((j) => j.leftPart === 'P1')!.sequence
    // the same bases once more, in the middle of P3
    const again = [plain[0], plain[1], { ...plain[2], sequence: plant(plain[2].sequence, overlap, 250) }]
    const second = designed(again)
    const problems = buildPlanFromTubes(second.prepared, [second.tube], [], []).verification.problems
    expect(problems.some((p) => new RegExp(`the overlap between P1 and P2 \\(${overlap.length} nt\\) occurs 2 times in the joined molecule`).test(p))).toBe(true)
  })
})
