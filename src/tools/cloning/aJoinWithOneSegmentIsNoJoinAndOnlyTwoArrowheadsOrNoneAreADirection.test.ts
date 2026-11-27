// Two readings of a part's annotations at their edges (partAnnotations.ts), found by the mutation test of the Custom cloning core (stage 2, level D) as seen by no unit test:
//   - a `locations` list with ONE segment is no join (a joined feature has two or more): the annotation is read as the plain range it also states;
//   - the arrowhead rule: only two arrowheads or none are a statement of direction (BOTH, NONE), so TOP and BOTTOM, what OVE's own dialog leaves on every feature, say nothing.
import { describe, expect, it } from 'vitest'
import { annotationsInRange, directionOfArrowhead } from './partAnnotations'

describe('a feature that lists one segment', () => {
  it('is read as the range from its first to its last base, not as a join of that one segment', () => {
    const sd = { features: [{ name: 'f', type: 'CDS', start: 10, end: 50, strand: 1, locations: [{ start: 20, end: 30 }] }], primers: [] }
    const [a] = annotationsInRange(sd, { start: 0, end: 99 }, 200)
    expect({ start: a.start, end: a.end, locations: a.locations }).toEqual({ start: 10, end: 50, locations: undefined })
  })

  it('two segments are a join', () => {
    const sd = { features: [{ name: 'f', type: 'CDS', start: 10, end: 50, strand: 1, locations: [{ start: 10, end: 20 }, { start: 40, end: 50 }] }], primers: [] }
    const [a] = annotationsInRange(sd, { start: 0, end: 99 }, 200)
    expect(a.locations).toEqual([{ start: 10, end: 20 }, { start: 40, end: 50 }])
  })
})

describe('the direction an arrowhead stands for', () => {
  it('two arrowheads or none are a statement; one along the strand is not', () => {
    expect(directionOfArrowhead('BOTH')).toEqual(['BOTH'])
    expect(directionOfArrowhead(' none ')).toEqual(['NONE'])
    expect(directionOfArrowhead('TOP')).toBeUndefined()
    expect(directionOfArrowhead('BOTTOM')).toBeUndefined()
    expect(directionOfArrowhead(undefined)).toBeUndefined()
  })
})
