// The ranges an annotation covers: a join lists its exons, anything else is its one range.
import { describe, expect, it } from 'vitest'
import { spansOfFeature } from './featureSpans'

describe('spansOfFeature', () => {
  it('is the one range of an ordinary annotation, also where it crosses the origin of a circle', () => {
    expect(spansOfFeature({ start: 100, end: 200 })).toEqual([{ start: 100, end: 200 }])
    expect(spansOfFeature({ start: 900, end: 50 })).toEqual([{ start: 900, end: 50 }])
  })

  it('is the exons of a joined annotation, in the order it lists them, and not the stretch from its first base to its last', () => {
    const exons = [{ start: 100, end: 200 }, { start: 300, end: 400 }]
    expect(spansOfFeature({ start: 100, end: 400, locations: exons })).toEqual(exons)
  })

  it('takes one location for no join: a join has at least two ranges', () => {
    expect(spansOfFeature({ start: 100, end: 400, locations: [{ start: 100, end: 400 }] })).toEqual([{ start: 100, end: 400 }])
    expect(spansOfFeature({ start: 100, end: 400, locations: [] })).toEqual([{ start: 100, end: 400 }])
    expect(spansOfFeature({ start: 100, end: 400, locations: null })).toEqual([{ start: 100, end: 400 }])
  })

  it('hands out a copy: the annotation keeps its own list', () => {
    const exons = [{ start: 1, end: 2 }, { start: 5, end: 6 }]
    const spans = spansOfFeature({ start: 1, end: 6, locations: exons })
    spans.pop()
    expect(exons).toHaveLength(2)
  })
})
