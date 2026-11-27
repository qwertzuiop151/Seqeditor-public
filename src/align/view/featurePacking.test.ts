// ISSUE #102 — the alignment's feature track was as tall as the construct's busiest region, so a
// plasmid with 20-30 lanes spent half the window on a track showing five of them. The track is now
// packed from the features that reach into the visible window only; this pins what that means.
import { describe, it, expect } from 'vitest'
import { packFeatures, packVisible } from './feature-utils'
import type { Feature } from './types'

const item = (idx: number, x: number, w: number) => ({ idx, x, w })

describe('packVisible', () => {
  it('leaves out everything that does not reach into the window', () => {
    const { lanes, laneCount } = packVisible([item(0, 0, 50), item(1, 1000, 50)], 900, 1200)
    expect(lanes.has(0)).toBe(false)
    expect(lanes.get(1)).toBe(0)
    expect(laneCount).toBe(1)
  })

  it('counts a feature that only overlaps the edge of the window', () => {
    const { lanes } = packVisible([item(0, 850, 100)], 900, 1200) // ends inside
    expect(lanes.get(0)).toBe(0)
  })

  it('compresses features whose GLOBAL lanes were far apart', () => {
    // Three features that do not overlap each other. Globally they might sit on lanes 0, 7 and 19
    // because of what surrounds them elsewhere in the construct; in this window they need one lane.
    const items = [item(0, 100, 40), item(1, 200, 40), item(2, 300, 40)]
    const { laneCount, lanes } = packVisible(items, 0, 400)
    expect(laneCount).toBe(1)
    expect([...lanes.values()]).toEqual([0, 0, 0])
  })

  it('still stacks features that genuinely overlap in the window', () => {
    const { laneCount } = packVisible([item(0, 100, 200), item(1, 150, 200)], 0, 400)
    expect(laneCount).toBe(2)
  })

  it('is exactly as tall as the busiest point IN VIEW, not in the construct', () => {
    // Five features piled on top of each other far to the right; one lonely feature on the left.
    const piled = [1, 2, 3, 4, 5].map((n) => item(n, 5000, 300))
    const items = [item(0, 100, 40), ...piled]
    expect(packVisible(items, 0, 400).laneCount).toBe(1)      // left window: one lane
    expect(packVisible(items, 4900, 5400).laneCount).toBe(5)  // right window: five
    // The global packing is what the old track was sized from, and it is the larger number.
    expect(packVisible(items, 0, 6000).laneCount).toBe(5)
  })
})

describe('packFeatures still assigns the global lanes the visible pass re-packs', () => {
  it('gives overlapping features different lanes over the whole alignment', () => {
    const seq = 'ACGT'.repeat(50) // 200 columns, no gaps, so column == position
    const features: Feature[] = [
      { label: 'a', type: 'CDS', start: 1, end: 100, strand: 1 },
      { label: 'b', type: 'CDS', start: 50, end: 150, strand: 1 },
      { label: 'c', type: 'CDS', start: 160, end: 190, strand: 1 },
    ] as Feature[]
    const { items, laneCount } = packFeatures(features, seq, 1)
    expect(laneCount).toBe(2)
    expect(items.map((i) => i.lane)).toEqual([0, 1, 0])
  })
})
