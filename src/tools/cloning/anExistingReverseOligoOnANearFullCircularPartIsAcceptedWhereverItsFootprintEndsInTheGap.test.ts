// An existing reverse oligo whose footprint reaches into the gap that a near-full circular part leaves out of its circle (whole-app review stage 2, package 6: cui2-06 and cui2-07 of the window checks).
// findExistingOligos found the lab's oligo for every place its footprint could end in the gap, and the planners' own check (fixedAnnealing) refused it from half the gap on, because it placed the END of the
// footprint on the circle by itself: an end more than half the gap behind the part was taken for one in front of it. The plan then went on without the lab's oligo, silently, and an oligo was ordered again.
import { describe, expect, it } from 'vitest'
import { findExistingOligos } from './existingOligos'
import { fixedAnnealing } from './primerDesign'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna, part as other } from './cloningTestSequences'
import { isFailure } from './cloningTypes'
import { revComp } from '../../util/dna'

describe('a reverse oligo on the backbone of a circle that leaves 40 bases out', () => {
  const N = 2000
  const source = randomDna(N, 1001, ALL_SITES)
  const partLen = 1960
  const gap = N - partLen
  const part = { id: 'BB', name: 'Backbone', sequence: source.slice(0, partLen), template: { sequence: source, circular: true, start: 0 } }
  const tpl = { seq: source, circular: true, offset: 0, length: partLen } // what the planners hand to fixedAnnealing for this part
  /** The reverse oligo (no tail) whose footprint on the top strand ends `intoGap` bases behind the part's last base. */
  const oligoEndingInTheGap = (intoGap: number, n = 35) => revComp(source.slice(partLen - 1 + intoGap - n + 1, partLen + intoGap))

  it('is accepted by the planners wherever the footprint ends in the gap, as it is found', () => {
    const refused: number[] = []
    const notFound: number[] = []
    for (let intoGap = 0; intoGap < gap; intoGap++) {
      const oligo = oligoEndingInTheGap(intoGap)
      if (!findExistingOligos(part, [{ name: 'oRev', sequence: oligo }]).reverse) notFound.push(intoGap)
      if (!fixedAnnealing(tpl, oligo, 'reverse')) refused.push(intoGap)
    }
    expect(notFound).toEqual([])
    expect(refused).toEqual([])
  })

  it('and it is the whole oligo that anneals (nothing of it is left to be a tail)', () => {
    for (const intoGap of [0, 10, 22, 30, 39]) {
      const r = fixedAnnealing(tpl, oligoEndingInTheGap(intoGap), 'reverse')
      expect(r?.annealing.length, `${intoGap} bases into the gap`).toBe(35)
      expect(r?.tail).toBe('')
    }
  })

  it('an oligo whose footprint lies inside the part, far from its last base, is still not an oligo of that end', () => {
    // the footprint of a reverse oligo of the end must reach the part's last base: this one pairs 1400 bases before it
    const inside = revComp(source.slice(500, 535))
    expect(fixedAnnealing(tpl, inside, 'reverse')).toBeNull()
  })

  it('the plan takes the lab\'s oligo as the outer primer of the arc that ends with the backbone, wherever it ends in the gap', () => {
    for (const intoGap of [0, 22, 39]) {
      const parts = [{ ...part, fixedReverse: oligoEndingInTheGap(intoGap), fixedReverseName: 'oRev' }, other('I1', 400, 1011), other('I2', 500, 1012)]
      // the first way the search cuts three parts is the arc (I2 + Backbone) and the single part I1: the backbone ends the arc, so its reverse oligo is the outer primer of that reaction
      const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'two-step', enzymes: ['BsaI', 'SapI', 'AarI'] } })
      expect(isFailure(plan) ? plan.reason : '').toBe('')
      if (isFailure(plan)) continue
      expect(plan.amplicons.map((a) => a.name), `${intoGap} bases into the gap`).toContain('I2 + Backbone')
      expect(plan.primers.some((p) => p.existing && p.name === 'oRev'), `${intoGap} bases into the gap`).toBe(true)
    }
  })
})
