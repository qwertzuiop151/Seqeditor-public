// Golden Gate status line "N other closed rings with these parts": it counts only the rings that have no recognition site left. A ring that still has one is cut again by the
// reaction, so it is no second product; the ring of the discarded backbones, which every ordinary assembly makes, is such a ring (whole-app review stage 2, gg-07: the line used to
// count it and so announced a second ring with every assembly). Every site count below is made from the bases (`bsaiSitesInCircle`), not by the code under test.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { digestPart, solveRings } from './assemble'
import { assemblyState } from './assemblyState'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, bsaiSitesInCircle, dest, entry, filler, handDigest, handFragment } from './syntheticParts'

const digestsOf = (parts: ReturnType<typeof entry>[]) => parts.map((p) => digestPart(p, BSAI))

describe('the other closed rings of an ordinary assembly', () => {
  // three modules and a destination vector, as the kit's level-1 plasmids: the ring of the three modules in the destination, and the ring that the three discarded backbones
  // and the destination's cassette make between them
  const kit = [entry('pProm', OH.A, filler(120, 1), OH.B, 1), entry('pTag', OH.B, filler(120, 2), OH.C, 2), entry('pTerm', OH.C, filler(120, 3), OH.D, 3), dest('pDest', OH.A, OH.D, 4).part]

  it('are none, although the discarded backbones close a ring of their own that keeps sites (control: that ring is there)', () => {
    const found = solveRings(digestsOf(kit), BSAI)
    expect(found.total).toBe(2)
    expect(found.rings.map((r) => bsaiSitesInCircle(r.sequence) > 0)).toEqual([false, true])
    expect(found.siteFree).toBe(1)
    const state = assemblyState(kit, BSAI, GREENGATE_SYSTEM, [])
    expect(state.ring?.sites).toBe(0)
    expect(state.otherRings).toBe(0)
  })
})

describe('a module that fits either way round', () => {
  // `mid` begins with GGCT and ends with its reverse complement AGCC, so it closes the ring forward and reversed: two rings without a site, and the backbones' ring besides
  const kit = [entry('pre', OH.A, filler(80, 7), 'GGCT', 42), entry('mid', 'GGCT', filler(80, 6), revComp('GGCT'), 41), entry('post', revComp('GGCT'), filler(80, 8), OH.D, 43), dest('d', OH.A, OH.D, 6).part]

  it('gives one other closed ring without a site, and the ring of the backbones is not counted', () => {
    const found = solveRings(digestsOf(kit), BSAI)
    expect(found.rings.filter((r) => bsaiSitesInCircle(r.sequence) === 0)).toHaveLength(2)
    expect(found.total).toBeGreaterThan(found.siteFree)
    expect(found.siteFree).toBe(2)
    expect(assemblyState(kit, BSAI, GREENGATE_SYSTEM, []).otherRings).toBe(1)
  })
})

describe('the rings without a site among rings that were not built', () => {
  const X = 'ACCT'
  const Y = 'AACA'
  const Z = 'GGCT'
  // P1 has two ways to stand between Y and Z: forward, or reversed (its ends are then the reverse complements); P0 and P2 close the ring round it
  const p0 = handFragment('P0', X, Y, filler(40, 71), filler(40, 72))
  const p2 = handFragment('P2', Z, X, filler(40, 78), filler(40, 79))
  const forward = handFragment('P1', Y, Z, filler(46, 80), filler(46, 81))
  const reversed = handFragment('P1', revComp(Z), revComp(Y), filler(46, 76), filler(46, 77))
  const withSite = handFragment('P1', Y, Z, filler(20, 73) + 'GGTCTC' + filler(20, 74), filler(46, 75), 1)
  const digests = (p1: ReturnType<typeof handFragment>[]) => [handDigest('P0', [p0]), handDigest('P1', p1), handDigest('P2', [p2])]

  it('are counted by the fragments own site counts when only the best ring is built', () => {
    const all = solveRings(digests([forward, reversed]), BSAI)
    const one = solveRings(digests([forward, reversed]), BSAI, { maxRings: 1 })
    expect(all.siteFree).toBe(2)
    expect(one.rings).toHaveLength(1)
    expect(one.siteFree).toBe(2)
  })

  it('leave out a ring that holds a site, built or not', () => {
    const all = solveRings(digests([withSite, reversed]), BSAI)
    expect(all.total).toBe(2)
    expect(all.siteFree).toBe(1)
    expect(solveRings(digests([withSite, reversed]), BSAI, { maxRings: 1 }).siteFree).toBe(1)
  })

  it('are none where every ring keeps a site', () => {
    const only = solveRings(digests([withSite]), BSAI)
    expect(only.total).toBe(1)
    expect(only.rings[0].sites).toBeGreaterThan(0)
    expect(only.siteFree).toBe(0)
  })
})
