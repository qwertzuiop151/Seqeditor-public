// Golden Gate ring ranking and orientation, on digests that are written out by hand (overhangs and bases chosen here, no plasmid cut): the ring with fewer recognition sites left comes
// before the ring with fewer reversed parts, the search builds the best `maxRings` by that same order, and a ring is left as found where the system names nothing of it or names
// two places equally. Found by the mutation test of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs): the order of the two criteria, the direction chosen where a reading
// names as many overhangs as the other, and the first of two equal starting points each changed no test and no check of the end-to-end gate.
// The sites that remain in a ring are counted here from the bases (GGTCTC and its reverse complement, round the circle), not by the code under test.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { orientRing, solveRings, type Fragment, type PartDigest, type Ring } from './assemble'
import { BSAI, filler } from './syntheticParts'

const X = 'ACCT'
const Y = 'AACA'
const Z = 'GGCT'
const SITE = 'GGTCTC'

const frag = (partId: string, left: string, right: string, fwd: string, rev: string, siteCount = 0): Fragment => ({ index: 0, left, right, topStart: 0, topLen: fwd.length, botStart: 0, botLen: rev.length, siteCount, partId, fwd, rev, length: fwd.length })
const digest = (id: string, fragments: Fragment[]): PartDigest => ({ part: { id, name: id, sequence: '', circular: true, features: [] }, layout: { n: 0, sites: 0, blunt: false, spans: [] }, fragments })
/** Recognition sites of BsaI in a circular sequence, counted from the bases. */
const sitesIn = (seq: string) => {
  const round = seq + seq.slice(0, SITE.length - 1)
  return [SITE, revComp(SITE)].reduce((sum, s) => sum + round.split(s).length - 1, 0)
}
const placementsOf = (ring: Ring) => ring.placements.map((p) => `${p.part.id}${p.flipped ? '*' : ''}`)

// P0 X to Y, P1 Y to Z, P2 Z to X. P1 has TWO ways to stand between Y and Z: the fragment `withSite` (forward, carries a BsaI site) and `clean` (site-free, but it fits only reversed).
const p0 = frag('P0', X, Y, filler(40, 71), filler(40, 72))
const withSite = frag('P1', Y, Z, filler(20, 73) + SITE + filler(20, 74), filler(46, 75), 1)
const clean = frag('P1', revComp(Z), revComp(Y), filler(46, 76), filler(46, 77))
const p2 = frag('P2', Z, X, filler(40, 78), filler(40, 79))

describe('the ring that is offered first', () => {
  const digests = (p1: Fragment[]) => [digest('P0', [p0]), digest('P1', p1), digest('P2', [p2])]

  it('is built from the arrangement that was set up (control): one ring with a site and no reversed part, one without a site and one reversed part', () => {
    const { rings, total } = solveRings(digests([withSite, clean]), BSAI)
    expect(total).toBe(2)
    expect(rings.map((r) => [sitesIn(r.sequence), r.reversed]).sort()).toEqual([[0, 1], [1, 0]])
  })

  it('has fewer recognition sites left before it has fewer reversed parts', () => {
    const { rings } = solveRings(digests([withSite, clean]), BSAI)
    expect(rings.map((r) => [r.sites, r.reversed])).toEqual([[0, 1], [1, 0]])
    expect(placementsOf(rings[0])).toEqual(['P0', 'P1*', 'P2'])
  })

  it('is the better of ALL rings found where only the best one is built', () => {
    const { rings, total } = solveRings(digests([withSite, clean]), BSAI, { maxRings: 1 })
    expect(total).toBe(2)
    expect(rings).toHaveLength(1)
    expect(rings[0].sites).toBe(0)
  })

  it('is ranked again by the sites that REALLY remain in the ring, then by the reversed parts: the count a fragment is given beforehand only chooses which rings are built', () => {
    // the first fragment of P1 is said to hold one site and holds none in its bases (a junction can break a site as well as make one), so the search ranks the ring with the reversed part first
    const phantom = frag('P1', Y, Z, filler(46, 92), filler(46, 93), 1)
    const { rings } = solveRings(digests([phantom, clean]), BSAI)
    expect(rings.map((r) => [sitesIn(r.sequence), r.reversed])).toEqual([[0, 0], [0, 1]])
    expect(placementsOf(rings[0])).toEqual(['P0', 'P1', 'P2'])
  })

  it('has fewer reversed parts where the sites are equal, whichever ring the search found first', () => {
    const noSite = frag('P1', Y, Z, filler(46, 80), filler(46, 81))
    for (const order of [[noSite, clean], [clean, noSite]]) {
      const { rings } = solveRings(digests(order), BSAI)
      expect(rings.map((r) => [r.sites, r.reversed])).toEqual([[0, 0], [0, 1]])
      expect(placementsOf(rings[0])).toEqual(['P0', 'P1', 'P2'])
    }
  })
})

describe('the direction and the starting point of a ring', () => {
  const ringOf = (fragments: Fragment[]): Ring => {
    const { rings } = solveRings(fragments.map((f) => digest(f.partId, [f])), BSAI)
    expect(rings).toHaveLength(1)
    return rings[0]
  }
  const forward = ringOf([p0, frag('P1', Y, Z, filler(40, 82), filler(40, 83)), p2])

  it('is left as found where the system names none of its overhangs', () => {
    const oriented = orientRing(forward, new Map([['TTTT', 0]]))
    expect(placementsOf(oriented)).toEqual(placementsOf(forward))
    expect(oriented.sequence).toBe(forward.sequence)
  })

  it('is read in the direction that names more of its overhangs, and begins at the first one named', () => {
    // the system names the three overhangs as they are read on the OTHER strand
    const reversedNames = new Map([[revComp(X), 0], [revComp(Z), 1], [revComp(Y), 2]])
    const oriented = orientRing(forward, reversedNames)
    expect(placementsOf(oriented)).toEqual(['P2*', 'P1*', 'P0*'])
    expect(oriented.placements.map((p) => [p.left, p.right])).toEqual([[revComp(X), revComp(Z)], [revComp(Z), revComp(Y)], [revComp(Y), revComp(X)]])
    // and as they are read forward it stays: begins at X
    const named = new Map([[X, 0], [Y, 1], [Z, 2]])
    expect(placementsOf(orientRing(forward, named))).toEqual(['P0', 'P1', 'P2'])
  })

  it('begins at the first of two equal starting points: an overhang that stands at two places of the ring', () => {
    // four parts: X to Y, Y to X, X to Z, Z to X: the overhang X begins P0 and P2
    const parts = [frag('P0', X, Y, filler(30, 84), filler(30, 85)), frag('P1', Y, X, filler(30, 86), filler(30, 87)), frag('P2', X, Z, filler(30, 88), filler(30, 89)), frag('P3', Z, X, filler(30, 90), filler(30, 91))]
    const ring = ringOf(parts)
    expect(placementsOf(ring)).toEqual(['P0', 'P1', 'P2', 'P3'])
    expect(placementsOf(orientRing(ring, new Map([[X, 0], [Y, 1], [Z, 2]])))).toEqual(['P0', 'P1', 'P2', 'P3'])
  })
})
