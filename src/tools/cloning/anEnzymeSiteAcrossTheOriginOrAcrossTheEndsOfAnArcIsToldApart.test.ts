// Where a recognition site lies decides which enzymes a plan may use, and "where" depends on what is read as a circle:
//   - the CONSTRUCT is a circle: a site across its origin (the last part ends with the first half of the site, the first part begins with the second half) is a site of the construct and
//     rules the enzyme out of every reaction that is not meant to leave a site in the product;
//   - an ARC of parts joined in a tube is a line: the two ends of the arc are not neighbours, so a site that only appears when the arc is read as a circle is no site of the arc.
// Found by the mutation test of the Custom cloning core (stage 2, level D): counting the construct on a line, and an arc on a circle, were seen by no unit test and not by the gate against pydna
// (the planners fall back to the next enzyme or the simulation flags the plan, so the answer was the same; the report and the enzyme chosen were not).
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { analyseEnzymes, rankEnzymes } from './enzymeRanking'
import { prepareParts } from './prepareParts'
import { enzymeGeometry } from './enzymeGeometry'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const part = (id: string, sequence: string): CloningPart => ({ id, name: id, sequence })
const free = (len: number, seed: number) => randomDna(len, seed, ALL_SITES)

/** The enzyme the planners try first among these two, with the two halves of its site: the first half ends a part, the second begins the next one. */
const first = rankEnzymes(['BsaI', 'BsmBI'])[0]
const site = enzymeGeometry(first)!.site
const endHalf = site.slice(0, 3)
const startHalf = site.slice(3)

describe('a site across the origin of the construct', () => {
  const parts = [part('A', startHalf + free(600, 1)), part('B', free(600, 2)), part('C', free(600, 3) + endHalf)]

  it(`is a site of the construct: ${first} has one in the construct and none in any part`, () => {
    const prepared = prepareParts(parts)
    if ('failed' in prepared) throw new Error(prepared.reason)
    const [report] = analyseEnzymes([first], prepared).map((a) => a.report)
    expect(report.sitesPerPart).toEqual([0, 0, 0])
    expect(report.sitesInConstruct).toBe(1)
    expect(report.cleanEverywhere).toBe(false)
  })

  it(`so ${first} is not used, though it is the enzyme tried first`, () => {
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single', enzymes: ['BsaI', 'BsmBI'] } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    expect(plan.primers.map((p) => p.enzyme).filter(Boolean)).not.toContain(first)
    expect(plan.primers.some((p) => p.enzyme)).toBe(true)
  })
})

describe('the sites of the enzymes in the finished product', () => {
  it('are counted on the circle: an enzyme used for the arcs reports a site that lies across the origin of the finished circle', () => {
    // The search cuts four parts into the arcs (D + A) and (B + C) first, and the finished circle is written from D on. The site lies across C | D (C ends with its first half, D begins with its
    // second): across the origin of that circle, and in neither arc (a line holds none), so the enzyme tried first joins both arcs; the closing tube takes the other enzyme, the one the circle
    // holds no site of. The product holds one site of the first one, which a count along a line does not see.
    const parts = [part('A', free(600, 21)), part('B', free(600, 22)), part('C', free(600, 23) + endHalf), part('D', startHalf + free(600, 24))]
    const other = ['BsaI', 'BsmBI'].find((n) => n !== first)!
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'two-step', enzymes: ['BsaI', 'BsmBI'] } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    expect(plan.junctions.filter((j) => j.stage === 1).map((j) => `${j.leftPart}|${j.rightPart}:${j.enzyme}`).sort()).toEqual([`B|C:${first}`, `D|A:${first}`])
    expect(plan.verification.sitesInProduct).toEqual({ [first]: 1, [other]: 0 })
  })
})

describe('a site that only appears when an arc is read as a circle', () => {
  // The arc A + B begins with the second half of the site and ends with its first half: a line has no site, the circle of the two has one. The list starts at B (the circle is A, B, C, D), so that
  // the first way the search cuts four parts is the arcs (A + B) and (C + D), and A + B is Tube A.
  const parts = [part('B', free(600, 12) + endHalf), part('C', free(600, 13)), part('D', free(600, 14)), part('A', startHalf + free(600, 11))]

  it('set-up: no site in the construct, none in any part, and the enzyme tried first is the one whose halves are planted', () => {
    const prepared = prepareParts(parts)
    if ('failed' in prepared) throw new Error(prepared.reason)
    const [report] = analyseEnzymes([first], prepared).map((a) => a.report)
    expect(report.sitesInConstruct).toBe(0)
    expect(rankEnzymes(['BsaI', 'BsmBI'])[0]).toBe(first)
  })

  it(`the tube of the arc uses ${first}, the enzyme tried first`, () => {
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'two-step', enzymes: ['BsaI', 'BsmBI'] } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    expect(plan.amplicons.map((a) => a.name)).toContain('A + B')
    const tubeA = plan.stages.flatMap((s) => s.reactions).filter((r) => r.name.startsWith('Tube A:') && !r.name.endsWith('PCR'))
    expect(tubeA.map((r) => r.name)).toEqual([`Tube A: ${first}`])
  })
})
