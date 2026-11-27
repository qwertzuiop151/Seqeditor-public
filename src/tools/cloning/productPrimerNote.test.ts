// The product of a plan has to hold what its oligos are made of: every primer drawn on it carries its full sequence, tail included, in its
// note, so the map is self-contained. The drawn span covers only the bases that pair with the finished construct.
import { describe, expect, it } from 'vitest'
import { productOfPlan } from './cloningProduct'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })

describe('primers on the product', () => {
  for (const chemistry of ['typeIIS', 'gibson'] as const) {
    it(`${chemistry}: each primer note carries the full sequence, 5' to 3'`, () => {
      const plan = planCloning([part('A', 900, 71), part('B', 700, 72)], chemistry === 'typeIIS' ? { chemistry, typeIIS: { enzymes: ['SapI'] } } : { chemistry })
      if (isFailure(plan)) throw new Error(plan.reason)
      const oligos = plan.primers.map((p) => ({ name: p.name, sequence: p.sequence }))
      const product = productOfPlan(plan, 'p', oligos)
      const drawn = product.features.filter((f) => f.type === 'PCR_primer')
      expect(drawn.length).toBeGreaterThan(0)
      for (const f of drawn) {
        const o = plan.primers.find((p) => p.name === f.name)!
        expect(f.notes.note.join(' ')).toContain(`sequence, 5' to 3': ${o.sequence}`)
        // the drawn span is only what pairs with the construct, so it is never longer than the oligo
        const span = f.end >= f.start ? f.end - f.start + 1 : product.sequence.length - f.start + f.end + 1
        expect(span).toBeLessThanOrEqual(o.sequence.length)
      }
    })
  }
})
