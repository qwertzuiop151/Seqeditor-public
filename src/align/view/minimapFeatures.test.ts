// Issue #169: the overview strip under an alignment drew only the `source` feature, which spans the
// whole construct and, as the largest non-overlapping feature, blocked every other one.
import { describe, it, expect } from 'vitest'
import { minimapFeatures } from './feature-utils'

const f = (type: string, label: string, start: number, end: number) => ({ type, label, start, end, strand: 1 })

describe('minimapFeatures', () => {
  it('leaves the source feature out, so the real features are shown', () => {
    const got = minimapFeatures([f('source', 'synthetic DNA construct', 1, 5000), f('CDS', 'GFP', 100, 820), f('promoter', 'T7', 20, 90)])
    expect(got.map((x) => x.label).sort()).toEqual(['GFP', 'T7'])
  })
  it('still keeps the largest of two overlapping features', () => {
    const got = minimapFeatures([f('gene', 'big', 100, 900), f('CDS', 'small', 200, 300)])
    expect(got.map((x) => x.label)).toEqual(['big'])
  })
})
