// Centroid, MEA, mountain plot and state probabilities from a pair list: small cases worked out by hand. The comparison with ViennaRNA's own
// centroid and MEA on whole sequences is in rnaFold.test.ts (fixture) and in dev/rnafold/rnafold-against-viennarna-gate.mjs.
import { describe, expect, it } from 'vitest'
import { centroidStructure, maximumExpectedAccuracy, mountainOfEnsemble, mountainOfStructure, stateProbabilitiesOfStructure } from './ensembleSummaries'
import { dotBracketToPairTable } from './foldInput'

const pairs = (list: [number, number, number][]) => ({ i: Int32Array.from(list.map((x) => x[0])), j: Int32Array.from(list.map((x) => x[1])), p: Float64Array.from(list.map((x) => x[2])) })

describe('centroid structure', () => {
  it('holds exactly the pairs above 0.5 and reports the mean distance to the ensemble', () => {
    const c = centroidStructure(8, pairs([[0, 7, 0.9], [1, 6, 0.5], [2, 5, 0.3]]))
    expect(c.dotBracket).toBe('(......)')
    expect(c.distance).toBeCloseTo(0.1 + 0.5 + 0.3, 12)
  })
})

describe('maximum expected accuracy structure', () => {
  it('takes a pair whose double probability outweighs the unpaired probabilities of its bases', () => {
    // pair (0,7) 0.9: 2 * 0.9 = 1.8 against the unpaired probabilities 0.1 + 0.1 of its bases
    const m = maximumExpectedAccuracy(8, pairs([[0, 7, 0.9]]))
    expect(m.dotBracket).toBe('(......)')
    // score: 2 gamma p for the pair plus the unpaired probability (1) of the six free bases plus the two paired bases' 0.1 each is NOT counted (they are paired)
    expect(m.score).toBeCloseTo(1.8 + 6, 9)
  })
  it('leaves a weak pair out, and a larger gamma brings it in', () => {
    const weak = pairs([[0, 7, 0.3]])
    expect(maximumExpectedAccuracy(8, weak, 1).dotBracket).toBe('........')
    expect(maximumExpectedAccuracy(8, weak, 4).dotBracket).toBe('(......)')
  })
  it('an empty pair list leaves everything unpaired', () => {
    const m = maximumExpectedAccuracy(5, pairs([]))
    expect(m.dotBracket).toBe('.....')
    expect(m.score).toBeCloseTo(5, 12)
  })
})

describe('mountain plots', () => {
  it('count the pairs that enclose each base', () => {
    expect(Array.from(mountainOfStructure(dotBracketToPairTable('((..))')))).toEqual([0, 1, 2, 2, 1, 0])
    expect(Array.from(mountainOfStructure(dotBracketToPairTable('(.)(.)')))).toEqual([0, 1, 0, 0, 1, 0])
  })
  it('the ensemble version adds the probabilities', () => {
    const m = mountainOfEnsemble(6, pairs([[0, 5, 0.5], [1, 4, 0.25]]))
    expect(Array.from(m)).toEqual([0, 0.5, 0.75, 0.75, 0.5, 0])
  })
})

describe('state probabilities of a structure', () => {
  it('paired bases show their pair, unpaired bases the probability of being unpaired', () => {
    const s = dotBracketToPairTable('(..)')
    const v = stateProbabilitiesOfStructure(s, pairs([[0, 3, 0.8]]), Float64Array.of(0.2, 0.9, 0.7, 0.2))
    expect(Array.from(v)).toEqual([0.8, 0.9, 0.7, 0.8])
  })
})
