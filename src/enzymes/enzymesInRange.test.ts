// issue #47 — the pure range filter: keep enzyme cuts inside a selection, sort by position, handle an
// origin-spanning selection. The cut computation itself is OVE's (getCutsitesFromSequence).
import { describe, it, expect } from 'vitest'
import { enzymesCuttingInRange } from './enzymesInRange'

const byName = {
  EcoRI: [{ topSnipPosition: 10, restrictionEnzyme: { name: 'EcoRI' } }],
  BamHI: [
    { topSnipPosition: 5, restrictionEnzyme: { name: 'BamHI' } },
    { topSnipPosition: 50, restrictionEnzyme: { name: 'BamHI' } },
  ],
  NotI: [{ topSnipPosition: 95, restrictionEnzyme: { name: 'NotI' } }],
}

describe('enzymesCuttingInRange', () => {
  it('keeps only cuts inside [start, end], sorted by position', () => {
    const res = enzymesCuttingInRange(byName, 4, 12)
    expect(res).toEqual([
      { name: 'BamHI', position: 5, totalCuts: 2 },
      { name: 'EcoRI', position: 10, totalCuts: 1 },
    ])
  })

  it('reports each cut of a multi-cutter separately but carries its total', () => {
    const res = enzymesCuttingInRange(byName, 0, 60)
    expect(res.map((r) => `${r.name}@${r.position}`)).toEqual(['BamHI@5', 'EcoRI@10', 'BamHI@50'])
    expect(res.find((r) => r.position === 50)!.totalCuts).toBe(2)
  })

  it('matches an origin-spanning selection (start > end)', () => {
    // selection wraps the origin: positions >= 90 OR <= 6
    const res = enzymesCuttingInRange(byName, 90, 6)
    expect(res.map((r) => r.name)).toEqual(['BamHI', 'NotI']) // BamHI@5 (<=6) and NotI@95 (>=90)
  })

  it('returns nothing when no cut is inside the range', () => {
    expect(enzymesCuttingInRange(byName, 20, 40)).toEqual([])
  })
})
