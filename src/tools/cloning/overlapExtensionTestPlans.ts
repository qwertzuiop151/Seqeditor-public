// The plans of the tests of a part made by overlap extension, made ONCE: lists of three parts, the middle one made by overlap extension (61 to 500 bases, the neighbours 600 bases), planned in both
// methods, a plan that exists kept with the list it was made from. 40 lists are asked for; most of them have a plan.
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { planCloning } from './planCloning'

export interface OverlapExtensionTestPlan {
  plan: CloningPlan
  input: CloningPart[]
  chemistry: string
  len: number
}

/** The list of three parts of one case: a backbone, the part made by overlap extension (`len` bases), a cassette. */
export const overlapExtensionTestParts = (len: number, seed: number): CloningPart[] => [
  { id: 'a', name: 'Backbone', sequence: randomDna(600, 1000 + seed, ALL_SITES) },
  { id: 'x', name: 'Insert', sequence: randomDna(len, 2000 + seed, ALL_SITES), madeBy: 'overlap' },
  { id: 'c', name: 'Cassette', sequence: randomDna(600, 3000 + seed, ALL_SITES) },
]

export const overlapExtensionTestPlans: OverlapExtensionTestPlan[] = []
for (let seed = 1; seed <= 20; seed++) {
  const len = 61 + ((seed * 53) % 440)
  for (const chemistry of ['typeIIS', 'gibson'] as const) {
    const input = overlapExtensionTestParts(len, seed)
    const plan = planCloning(input, { chemistry, typeIIS: { stages: 'single' }, gibson: { stages: 'single' } })
    if (!isFailure(plan)) overlapExtensionTestPlans.push({ plan, input, chemistry, len })
  }
}
