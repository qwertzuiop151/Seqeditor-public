// The simulation of a Type IIS reaction counts the cuts the enzyme makes in every amplicon and says so when the number is not the one designed (one cut at each end that is joined): an amplicon that
// is cut MORE often than designed (a site in the middle of a part that the design did not know) is reported with both numbers. Found by the mutation test of the Custom cloning core (stage 2,
// level D): reporting only a count that is too small was seen by no unit test and not by the gate against pydna.
import { describe, expect, it } from 'vitest'
import { analyseEnzymes } from './enzymeRanking'
import { partTpl, prepareParts } from './prepareParts'
import { type PreparedParts } from './planTubes'
import { designTube } from './typeIISDesign'
import { buildPlanFromTubes, type TypeIISTube } from './planTubes'
import { ALL_SITES, plant, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, type CloningPart } from './cloningTypes'

const part = (id: string, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(600, seed, ALL_SITES) })

describe('the cuts of an enzyme in an amplicon', () => {
  const prepared = prepareParts([part('A', 1), part('B', 2), part('C', 3)]) as PreparedParts
  const [bsaI] = analyseEnzymes(['BsaI'], prepared)
  const molecules = prepared.spans.map((s) => ({ id: s.id, name: s.name, start: s.start, length: s.length }))
  const res = designTube({ target: prepared.target, molecules, templates: prepared.parts.map((_, i) => partTpl(prepared, i)), closed: true, geo: bsaI.geo, rules: DEFAULT_RULES })
  if (!res.ok) throw new Error(`set-up: ${res.reason}`)
  const tube: TypeIISTube = { kind: 'typeIIS', stage: 1, label: 'Tube A', geo: bsaI.geo, closed: true, design: res.design, outputId: null }

  it('set-up: the designed reaction makes the construct and nothing is reported', () => {
    const plan = buildPlanFromTubes(prepared, [tube], [], [])
    expect(plan.verification.problems).toEqual([])
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('a site that the design did not know, in the middle of a part, is reported: three cuts, two expected', () => {
    const tampered: PreparedParts = { ...prepared, parts: prepared.parts.map((p, i) => (i === 1 ? { ...p, sequence: plant(p.sequence, 'GGTCTC', 300) } : p)) }
    const plan = buildPlanFromTubes(tampered, [tube], [], [])
    expect(plan.verification.problems.some((p) => p.startsWith('B: BsaI cuts its amplicon 3 times, expected 2'))).toBe(true)
  })
})
