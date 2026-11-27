// Golden Gate cut layout: what lies between two cuts of one plasmid is a FRAGMENT only where its two strands overlap, and two sites that make the very same cut are ONE cut.
// Whole-app review stage 2, ggB-02 and gg-04. Every expected position below is derived from where the sites are put (a site cuts a fixed distance from itself: BbsI GAAGAC
// 8 and 12 bases from the first base of the site on the top and the bottom strand, BsaI GGTCTC 7 and 11; a site read from the other strand cuts the same distance to its LEFT),
// never read from the layout under test.
import { describe, expect, it } from 'vitest'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { cutLayout, cutPointsOf, digestPart, solveRings, type SourcePart } from './assemble'
import { assemblyState } from './assemblyState'
import { indexFragments, partOf, siteFree } from './fragmentIndex'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, entry, filler } from './syntheticParts'

const BBSI = getKnownEnzyme('BbsI')!
const part = (name: string, sequence: string, circular = true): SourcePart => ({ id: name, name, sequence, circular, features: [] })
const record = (p: SourcePart): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${p.name}.gb`, displayName: `${p.name}.gb`, comments: [], circular: p.circular, length: p.sequence.length, sequence: p.sequence, features: [], name: p.name })

// BbsI: the forward site GAAGAC starts at 300 and cuts the top strand at 308 and the bottom strand at 312 (the overhang is bases 308 to 311).
// The reverse site GTCTTC that starts at `p` cuts the top strand at p - 6 and the bottom strand at p - 2.
const BB_LEFT = filler(300, 21, BBSI)
const BB_RIGHT = filler(300, 22, BBSI)
/** A BbsI plasmid whose forward site starts at 300 and whose reverse site starts at `reverseAt`; the bases between the two sites are `between`. */
const bbsiPlasmid = (reverseAt: number, between = filler(reverseAt - 306, 23, BBSI)) => BB_LEFT + 'GAAGAC' + between + 'GTCTTC' + BB_RIGHT

describe('cuts that lie closer together than the overhang is long', () => {
  // reverse site at 317: top cuts at 308 and 311 (3 apart), bottom cuts at 312 and 315: the top piece 308-310 and the bottom piece 312-314 do not meet
  const close = bbsiPlasmid(317)
  const n = close.length

  it('are the cuts the construct was built to make (control)', () => {
    const cuts = cutPointsOf(close.toUpperCase(), true, BBSI).cuts
    expect(cuts.map((c) => [c.top, c.bottom])).toEqual([[308, 312], [311, 315]])
  })

  it('leave no fragment between them: two single strands are no module, so the layout holds the long piece only', () => {
    const layout = cutLayout(close, true, BBSI)
    expect(layout.sites).toBe(2)
    expect(layout.spans).toHaveLength(1)
    const [long] = layout.spans
    expect(long.topLen).toBe(n - 3) // from the cut at 311 round the circle to the cut at 308
    expect(long.topStart).toBe(311)
    expect(long.left).toBe(close.slice(311, 315)) // the overhang of the cut that begins it
    expect(long.right).toBe(close.slice(308, 312)) // and of the cut that ends it
    expect(long.siteCount).toBe(2) // both sites lie in this piece
  })

  it('are not listed as a module of the folder and close no ring', () => {
    const listed = siteFree(indexFragments([record(part('close', close))], BBSI))
    expect(listed.filter((f) => f.length <= f.left.length)).toEqual([])
    // a partner that would close a ring with the 3-bp "piece": it presents the overhang that the piece ends in where the piece begins, and the one it begins with where it ends
    const partner = entry('partner', close.slice(311, 315), filler(100, 24, BBSI), close.slice(308, 312), 25, BBSI)
    const rings = solveRings([digestPart(part('close', close), BBSI), digestPart(partner, BBSI)], BBSI)
    expect(rings.rings.filter((r) => r.placements.some((p) => p.part.id === 'close' && p.fragment.topLen <= 4))).toEqual([])
  })
})

describe('the shortest piece that still has a double-stranded stretch', () => {
  // BsaI cuts 7 and 11 bases from a forward site, and 5 and 1 bases to the left of a reverse site (overhang 4)
  const BS_LEFT = filler(300, 41)
  const BS_RIGHT = filler(300, 42)
  const bsaiPlasmid = (reverseAt: number) => BS_LEFT + 'GGTCTC' + filler(reverseAt - 306, 43) + revComp('GGTCTC') + BS_RIGHT
  const cutsOf = (reverseAt: number) => cutPointsOf(bsaiPlasmid(reverseAt).toUpperCase(), true, BSAI).cuts.map((c) => [c.top, c.bottom])

  it('is longer than the overhang by one: a piece of 4 (the overhang) has none, a piece of 5 shares one base pair', () => {
    // reverse site at 316: top cuts 307 and 311 (4 apart); at 317: 307 and 312 (5 apart)
    expect(cutsOf(316)).toEqual([[307, 311], [311, 315]])
    expect(cutsOf(317)).toEqual([[307, 311], [312, 316]])
    expect(cutLayout(bsaiPlasmid(316), true, BSAI).spans).toHaveLength(1)
    const five = cutLayout(bsaiPlasmid(317), true, BSAI).spans
    expect(five.map((s) => s.topLen).sort((a, b) => a - b)).toEqual([5, bsaiPlasmid(317).length - 5])
  })

  it('is far above the overhang in every ordinary entry plasmid, whose two spans still add up to the plasmid', () => {
    const p = entry('prom', OH.A, filler(120, 27), OH.B, 28)
    const layout = cutLayout(p.sequence, true, BSAI)
    expect(layout.spans).toHaveLength(2)
    expect(layout.spans.reduce((s, x) => s + x.topLen, 0)).toBe(p.sequence.length)
    expect(layout.spans.every((s) => s.topLen > s.left.length)).toBe(true)
  })
})

describe('two recognition sites that make the very same cut', () => {
  // reverse site at 314: top cut 308, bottom cut 312: the same two cuts as the forward site
  const between = filler(8, 23, BBSI)
  const twice = bbsiPlasmid(314, between)
  const n = twice.length
  const oneSite = BB_LEFT + 'GAAGAC' + between + 'A'.repeat(6) + BB_RIGHT // the forward site only: the same cut, made once
  // a one-site plasmid that makes this very cut: with it every ring that closes through the plasmid under test closes through exactly one fragment of it
  const partner = part('partner', filler(200, 40, BBSI) + 'GAAGAC' + between + 'A'.repeat(6) + filler(150, 41, BBSI))

  it('are two sites with one cut (control)', () => {
    const cuts = cutPointsOf(twice.toUpperCase(), true, BBSI).cuts
    expect(cuts.map((c) => [c.top, c.bottom])).toEqual([[308, 312], [308, 312]])
    expect(cutPointsOf(oneSite.toUpperCase(), true, BBSI).cuts.map((c) => [c.top, c.bottom])).toEqual([[308, 312]])
  })

  it('cut a circle once: one fragment of the whole plasmid with both sites in it, not two fragments of n', () => {
    const layout = cutLayout(twice, true, BBSI)
    expect(layout.sites).toBe(2)
    expect(layout.spans).toHaveLength(1)
    expect(layout.spans[0].topLen).toBe(n)
    expect(layout.spans[0].siteCount).toBe(2)
  })

  it('close every ring once, as the same plasmid with one site does', () => {
    const ringsWith = (seq: string) => solveRings([digestPart(part('x', seq), BBSI), digestPart(partner, BBSI)], BBSI).total
    expect(ringsWith(oneSite)).toBe(1)
    expect(ringsWith(twice)).toBe(1)
  })

  it('give the assembly state one closed ring, not a second one with the same parts', () => {
    const state = assemblyState([partOf(record(part('twice', twice))), partOf(record(partner))], BBSI, GREENGATE_SYSTEM, [])
    // the one ring keeps both sites (they lie in the one fragment), so it is no ring the reaction leaves standing and no other ring is counted, not a negative number either
    expect(state.ring?.sites).toBeGreaterThan(0)
    expect(state.otherRings).toBe(0)
    // the one ring is the ring of the state (found by the mutation test of the core: a state that kept no ring unless two were found changed no test)
    expect(state.ring?.placements).toHaveLength(2)
  })

  it('on a linear molecule are one cut, so no fragment lies between them', () => {
    expect(cutLayout(twice, false, BBSI).spans).toEqual([])
  })
})
