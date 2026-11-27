// The product of a plan carries one bar per part and one per junction: each covers exactly the bases of its part or of its overhang or overlap (also where it begins before the origin of the construct),
// and a part bar names the place of the part in the user's list. Found by the mutation test of the Custom cloning core (stage 2, level D): a part bar and a junction bar one base too long, and a
// part counted from zero, were seen by no unit test and not by the gate against pydna (which judges the annotations of the sources and the oligo bars).
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { productOfPlan } from './cloningProduct'
import type { PartAnnotation } from './partAnnotations'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const part = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(len, seed, ALL_SITES) })
const parts = [part('A', 420, 1), part('B', 380, 2), part('C', 510, 3)]
const lengthOf = (f: { start: number; end: number }, n: number) => ((f.end - f.start + n) % n) + 1

for (const chemistry of ['typeIIS', 'gibson'] as const) {
  describe(`${chemistry}: the bars of the product`, () => {
    const plan = planCloning(parts, { chemistry, typeIIS: { stages: 'single' }, gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    const n = plan.target.length
    const product = productOfPlan(plan, 'product', [], parts.map((p) => ({ id: p.id })))

    it('a part bar covers the bases of its part and says which part of the list it is', () => {
      for (const [i, span] of plan.parts.entries()) {
        const bar = product.features.find((f) => f.name === span.name && f.type === 'misc_feature')!
        expect(bar.start).toBe(span.start % n)
        expect(lengthOf(bar, n)).toBe(span.length)
        expect(bar.notes.note).toEqual([`part ${i + 1} of the assembly, ${span.length} bp`])
      }
    })

    it('an oligo is a primer of the product from 18 bases at its 3-prime end on, not from 17', () => {
      const at = 200
      const tail = 'ACGTACGTA' + (plan.target[at - 1] === 'A' ? 'C' : 'A') // its last base does not match the base before the stretch, so the stretch is exactly the bases at the 3-prime end
      const made = (matching: number) => productOfPlan(plan, 'product', [{ name: 'oX', sequence: tail + plan.target.slice(at, at + matching) }], parts.map((p) => ({ id: p.id }))).features.filter((f) => f.type === 'PCR_primer').map((f) => f.name)
      expect(made(18)).toEqual(['oX'])
      expect(made(17)).toEqual([])
    })

    it('an arrowhead that stands for a direction adds it where the original has none, and does not overwrite one it has', () => {
      const annotated: { id: string; annotations?: PartAnnotation[] }[] = [
        { id: 'A', annotations: [{ name: 'has', type: 'misc_feature', start: 10, end: 40, strand: 1 as const, qualifiers: { direction: ['RIGHT'] }, arrowheadType: 'BOTH' }, { name: 'hasNot', type: 'misc_feature', start: 60, end: 90, strand: 1 as const, qualifiers: {}, arrowheadType: 'BOTH' }] },
        { id: 'B' },
        { id: 'C' },
      ]
      const features = productOfPlan(plan, 'product', [], annotated).features
      expect(features.find((f) => f.name === 'has')!.notes.direction).toEqual(['RIGHT'])
      expect(features.find((f) => f.name === 'hasNot')!.notes.direction).toEqual(['BOTH'])
    })

    it('a junction bar covers exactly the bases of its overhang or overlap, the one at the origin included', () => {
      const bars = product.features.filter((f) => / (overhang|overlap)$/.test(f.name))
      expect(bars).toHaveLength(plan.junctions.length)
      for (const j of plan.junctions) {
        const bar = bars.find((f) => f.start === j.start % n)!
        expect(lengthOf(bar, n)).toBe(j.sequence.length)
      }
    })
  })
}
