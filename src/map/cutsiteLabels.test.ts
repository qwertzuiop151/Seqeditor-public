// Issue #71 — cut-site labels stacked on top of each other. These pin both halves: collapsing a
// position to one named cluster, and the tier assignment that keeps NEARBY clusters apart.

import { describe, it, expect } from 'vitest'
import { clusterCutsites, assignLabelTiers, labelWidth, type CutsiteCluster } from './cutsiteLabels'
import type { CutsiteMark } from './useCutsites'

const mark = (name: string, position: number, cuts = 1): CutsiteMark => ({
  id: `${name}:${position}`,
  name,
  position,
  cuts,
})

const byPos = (clusters: CutsiteCluster[]) => new Map(clusters.map((c) => [c.position, c]))

describe('clusterCutsites', () => {
  it('draws one label per cut position, not one per enzyme', () => {
    // The real bp-451 stack from pDC128, trimmed: eleven names on one base.
    const clusters = clusterCutsites([
      mark('MspI', 451),
      mark('HpaII', 451),
      mark('HapII', 451),
      mark('UbaN13I', 451),
      mark('Uba1439I', 451),
    ])
    expect(clusters).toHaveLength(1)
    expect(clusters[0].position).toBe(451)
  })

  it('leads with a name the lab actually stocks', () => {
    // Alphabetically 'MspI' loses to both Uba* names, and neither of those is a name anyone here
    // can order — the tube on the shelf has to lead.
    const [c] = clusterCutsites([mark('UbaN13I', 451), mark('Uba1439I', 451), mark('MspI', 451)])
    expect(c.names[0]).toBe('MspI')
    expect(c.label).toBe('MspI +2')
  })

  it('says how many it is standing in for, and keeps them all', () => {
    const [c] = clusterCutsites([mark('MspI', 451), mark('UbaN13I', 451), mark('Uba1439I', 451)])
    expect(c.label).toMatch(/\+2$/)
    expect(c.names).toHaveLength(3)
    expect(c.names).toContain('UbaN13I')
  })

  it('shows a lone enzyme with no "+n" tail', () => {
    const [c] = clusterCutsites([mark('EcoRI', 100)])
    expect(c.label).toBe('EcoRI')
    expect(c.names).toEqual(['EcoRI'])
  })

  it('keeps an isoschizomer under the name it was TICKED under', () => {
    // INVERTED 2026-07-29 (issue #82). This used to assert the opposite — AccEBI was renamed to
    // BamHI (its tube) and the two collapsed into one name. The rule is that a label
    // says the enzyme that was chosen: if AccEBI is ticked, AccEBI is what its cut is called. They
    // still share ONE label, because they share the base — but through position clustering, which
    // hides nothing: both names are in `names` and in the tooltip.
    const [c] = clusterCutsites([mark('BamHI', 700), mark('AccEBI', 700)])
    expect(c.names).toEqual(['BamHI', 'AccEBI'])
    expect(c.label).toBe('BamHI +1')
  })

  it('never merges different enzymes that merely cut at the same base', () => {
    // ggwcc / ggncc / catg — three real, different enzymes snipping one phosphate. Collapsing them
    // to one name would be a claim about the biology.
    const [c] = clusterCutsites([mark('AvaII', 2879), mark('Cfr45I', 2879), mark('Hin1II', 2879)])
    expect(c.names).toHaveLength(3)
    expect(c.names).toEqual(expect.arrayContaining(['AvaII', 'Cfr45I', 'Hin1II']))
  })

  it('keeps separate positions separate and sorts them', () => {
    const clusters = clusterCutsites([mark('XhoI', 900), mark('EcoRI', 100), mark('BamHI', 500)])
    expect(clusters.map((c) => c.position)).toEqual([100, 500, 900])
  })

  it('colours by the leading name\'s own cut count, not an isoschizomer\'s', () => {
    // A unique cutter must not be recoloured as a multi-cutter because some obscure isoschizomer of
    // it cuts more often.
    const c = byPos(clusterCutsites([mark('EcoRI', 300, 1), mark('UbaN13I', 300, 7)])).get(300)!
    expect(c.names[0]).toBe('EcoRI')
    expect(c.cuts).toBe(1)
  })
})

describe('assignLabelTiers', () => {
  it('keeps well-separated labels all on the first tier', () => {
    const tiers = assignLabelTiers(
      [
        { at: 0, size: 20 },
        { at: 100, size: 20 },
        { at: 200, size: 20 },
      ],
      3,
    )
    expect(tiers).toEqual([0, 0, 0])
  })

  it('pushes an overlapping neighbour to the next tier', () => {
    const tiers = assignLabelTiers(
      [
        { at: 0, size: 40 },
        { at: 10, size: 40 },
      ],
      3,
    )
    expect(tiers).toEqual([0, 1])
  })

  it('returns to a lower tier once it has cleared', () => {
    const tiers = assignLabelTiers(
      [
        { at: 0, size: 40 },
        { at: 10, size: 40 },
        { at: 20, size: 40 },
        { at: 500, size: 40 },
      ],
      3,
    )
    expect(tiers).toEqual([0, 1, 2, 0])
  })

  it('never drops a label when every tier is busy', () => {
    // Four labels on one spot with three tiers: the fourth is crowded, but it is still drawn.
    const tiers = assignLabelTiers(new Array(4).fill({ at: 0, size: 40 }), 3)
    expect(tiers).toHaveLength(4)
    expect(tiers.every((t) => t >= 0 && t < 3)).toBe(true)
  })

  it('treats one tier as "no staggering" rather than failing', () => {
    expect(assignLabelTiers([{ at: 0, size: 40 }, { at: 5, size: 40 }], 1)).toEqual([0, 0])
    expect(assignLabelTiers([{ at: 0, size: 40 }], 0)).toEqual([0])
  })
})

describe('labelWidth', () => {
  it('grows with the text and the font size', () => {
    expect(labelWidth('EcoRI', 9)).toBeGreaterThan(0)
    expect(labelWidth('BamHI +10', 9)).toBeGreaterThan(labelWidth('BamHI', 9))
    expect(labelWidth('EcoRI', 18)).toBeCloseTo(labelWidth('EcoRI', 9) * 2)
  })
})
