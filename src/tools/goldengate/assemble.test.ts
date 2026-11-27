// Overhang assembly on plasmids built by hand, so every expected product is known in advance.
// Entry plasmid:  backbone + site(fwd) + pad + OH_left + insert + OH_right + pad + site(rev) + backbone
// Destination:    backbone + OH_left + pad + site(rev) + cassette + site(fwd) + pad + OH_right + backbone
// (sites point INTO an entry plasmid's insert and OUT of a destination's cassette, as in the real kits).
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import {
  chainsOf,
  cutLayout,
  digestPart,
  orientRing,
  productOf,
  solveRings,
  type PartDigest,
  type SourceFeature,
  type SourcePart,
} from './assemble'
import { GREENGATE_SYSTEM, overhangLabel, overhangOrder } from './overhangSystems'
import { BSAI, OH, SAPI, dest, entry, filler } from './syntheticParts'

const digests = (parts: SourcePart[], e = BSAI): PartDigest[] => parts.map((p) => digestPart(p, e))
const sameCircle = (a: string, b: string) => a.length === b.length && ((b + b).includes(a) || (revComp(b) + revComp(b)).includes(a))

describe('cut layout', () => {
  it('reads a 4-nt overhang from both a forward and a reverse site, with the sites in the backbone fragment of an entry plasmid', () => {
    const p = entry('prom', OH.A, filler(200, 1), OH.B, 1)
    const l = cutLayout(p.sequence, true, BSAI)
    expect(l.sites).toBe(2)
    expect(l.spans.map((s) => `${s.left}>${s.right}:${s.siteCount}`).sort()).toEqual([`${OH.A}>${OH.B}:0`, `${OH.B}>${OH.A}:2`].sort())
  })

  it('takes the overhang length from the enzyme (SapI leaves 3 nt)', () => {
    const p = entry('x', 'GGA', filler(200, 2, SAPI), 'TCC', 2, SAPI)
    const l = cutLayout(p.sequence, true, SAPI)
    expect(l.spans.map((s) => `${s.left}>${s.right}`).sort()).toEqual(['GGA>TCC', 'TCC>GGA'])
  })
})

describe('ring closure', () => {
  it('assembles four parts into the one ring and reproduces the product base for base', () => {
    const insA = filler(200, 11)
    const insB = filler(150, 12)
    const insC = filler(180, 13)
    const d = dest('dest', OH.A, OH.D, 5)
    const parts = [entry('A', OH.A, insA, OH.B, 21), entry('B', OH.B, insB, OH.C, 22), entry('C', OH.C, insC, OH.D, 23), d.part]
    const r = solveRings(digests(parts), BSAI)
    expect(r.rings.length).toBeGreaterThan(0)
    const best = r.rings[0]
    expect(best.sites).toBe(0)
    // expected circle: OH_A+insA, OH_B+insB, OH_C+insC, OH_D, then the destination backbone
    // (a destination's left cut is its OH_left=D start; its backbone runs from the right cut round to it)
    const expected = OH.A + insA + OH.B + insB + OH.C + insC + OH.D + d.backboneRight + d.backboneLeft
    expect(sameCircle(best.sequence, expected)).toBe(true)
    expect(best.placements.map((p) => p.part.name).sort()).toEqual(['A', 'B', 'C', 'dest'])
  })

  it('names no ring while a part is missing and says which overhangs are left open', () => {
    const d = dest('dest', OH.A, OH.D, 5)
    const parts = [entry('A', OH.A, filler(100, 1), OH.B, 21), entry('C', OH.C, filler(100, 2), OH.D, 22), d.part]
    expect(solveRings(digests(parts), BSAI).rings).toHaveLength(0)
    const chains = chainsOf(digests(parts))
    // C-D, the vector (D to A) and A-B join into ONE chain from C to B; the open ends are the gap B>C
    expect(chains).toHaveLength(1)
    expect(chains[0].left).toBe(OH.C)
    expect(chains[0].right).toBe(OH.B)
  })

  it('keeps the vector backbone WITH its sites when only that closes (an intermediate vector)', () => {
    // intermediate vector: an entry-like plasmid whose slot A>H holds a placeholder; parts go into
    // the slot, the vector backbone (with both sites) stays in the product
    const vector = entry('M', OH.A, filler(120, 3), OH.H, 31)
    const parts = [vector, entry('A', OH.A, filler(90, 4), OH.B, 32), entry('B', OH.B, filler(90, 5), OH.H, 33)]
    const r = solveRings(digests(parts), BSAI)
    expect(r.rings.length).toBeGreaterThan(0)
    const best = r.rings[0]
    // the ring with fewest sites wins; here every closed ring keeps sites, and the vector part is its backbone
    const vp = best.placements.find((p) => p.part.name === 'M')!
    expect(vp.fragment.siteCount).toBe(2)
    expect(best.sites).toBe(2)
  })

  it('reports several rings when overhangs are reverse complements, the forward one first', () => {
    // a module whose two overhangs are reverse complements of each other fits either way round
    const mid = entry('mid', 'GGCT', filler(80, 6), 'AGCC', 41)
    const parts = [entry('pre', OH.A, filler(80, 7), 'GGCT', 42), mid, entry('post', 'AGCC', filler(80, 8), OH.D, 43), dest('d', OH.A, OH.D, 6).part]
    const r = solveRings(digests(parts), BSAI)
    expect(r.rings.length).toBeGreaterThanOrEqual(2)
    expect(r.rings[0].reversed).toBe(0)
    expect(r.rings.some((x) => x.reversed === 1 && x.sites === 0)).toBe(true)
  })

  it('finds no ring for an enzyme that leaves no overhang', () => {
    const p: SourcePart = { id: 'x', name: 'x', sequence: filler(400, 9), circular: true, features: [] }
    expect(solveRings(digests([p]), BSAI).rings).toHaveLength(0)
  })

  it('works with another enzyme and a 3-nt overhang', () => {
    const parts = [
      entry('a', 'GGA', filler(100, 1, SAPI), 'TCC', 51, SAPI),
      entry('b', 'TCC', filler(100, 2, SAPI), 'AAG', 52, SAPI),
      dest('d', 'GGA', 'AAG', 7, SAPI).part,
    ]
    const r = solveRings(digests(parts, SAPI), SAPI)
    expect(r.rings[0].sites).toBe(0)
    expect(r.rings[0].length).toBe(3 + 100 + 3 + 100 + 3 + 250 + 250)
  })
})

describe('product', () => {
  it('moves annotations into product coordinates, flips them with a reversed part, and marks every part', () => {
    const insA = filler(200, 61)
    const feat: SourceFeature = { name: 'gfp', type: 'CDS', start: 300 + 6 + 1 + 4 + 40, end: 300 + 6 + 1 + 4 + 79, strand: 1, qualifiers: { note: ['x'] } }
    const a = entry('A', OH.A, insA, OH.B, 61, BSAI, [feat])
    const d = dest('dest', OH.A, OH.B, 8)
    const r = solveRings(digests([a, d.part]), BSAI)
    const ring = r.rings[0]
    const product = productOf(ring, (o) => overhangLabel(GREENGATE_SYSTEM, o), 'p')
    const gfp = product.features.find((f) => f.name === 'gfp')!
    // the annotated bases are the same bases in the product, on the strand the part sits in
    const bases = product.sequence.slice(gfp.start, gfp.end + 1)
    const source = a.sequence.slice(feat.start, feat.end + 1)
    expect(gfp.strand === 1 ? bases : revComp(bases)).toBe(source)
    expect(product.features.filter((f) => f.type === 'misc_feature').map((f) => f.name).sort()).toEqual(['A', 'dest'])
  })

  it('keeps a two-headed or headless arrow, and turns a one-sided one with a part that is flipped', () => {
    const insA = filler(200, 62)
    const base = 300 + 6 + 1 + 4
    const flank: SourceFeature = { name: 'flank', type: 'misc_feature', start: base + 10, end: base + 40, strand: 1, qualifiers: {}, arrowheadType: 'NONE' }
    const arrow: SourceFeature = { name: 'arrow', type: 'CDS', start: base + 60, end: base + 100, strand: 1, qualifiers: { direction: ['RIGHT'] } }
    const a = entry('A', OH.A, insA, OH.B, 62, BSAI, [flank, arrow])
    const product = productOf(solveRings(digests([a, dest('d', OH.A, OH.B, 8).part]), BSAI).rings[0], (o) => o, 'p')
    expect(product.features.find((f) => f.name === 'flank')!.notes.direction).toEqual(['NONE'])
    const turned = product.features.find((f) => f.name === 'arrow')!
    expect(turned.notes.direction).toEqual([turned.strand === 1 ? 'RIGHT' : 'LEFT'])
  })

  it('drops a primer that a cut would clip but keeps one that lies inside', () => {
    const insA = filler(120, 71)
    const inside: SourceFeature = { name: 'inside', type: 'primer_bind', start: 300 + 6 + 1 + 4 + 10, end: 300 + 6 + 1 + 4 + 29, strand: 1, qualifiers: {} }
    const across: SourceFeature = { name: 'across', type: 'primer_bind', start: 300 + 6 + 1 - 5, end: 300 + 6 + 1 + 15, strand: 1, qualifiers: {} }
    const a = entry('A', OH.A, insA, OH.B, 71, BSAI, [inside, across])
    const product = productOf(solveRings(digests([a, dest('d', OH.A, OH.B, 9).part]), BSAI).rings[0], (o) => o, 'p')
    expect(product.features.some((f) => f.name === 'inside')).toBe(true)
    expect(product.features.some((f) => f.name === 'across')).toBe(false)
  })

  it('says so where a cut clips a feature: a sign by the name on the side the original goes on, and a note', () => {
    const insA = filler(120, 91)
    const left = 300 + 6 + 1 // the fragment's first base
    const right = left + 4 + insA.length // one past its last base
    const wholeInside: SourceFeature = { name: 'whole', type: 'CDS', start: left + 10, end: left + 50, strand: 1, qualifiers: { note: ['kept'] } }
    const clipsLeft: SourceFeature = { name: 'cutL', type: 'CDS', start: left - 5, end: left + 15, strand: 1, qualifiers: {} }
    const clipsRight: SourceFeature = { name: 'cutR', type: 'promoter', start: right - 10, end: right + 5, strand: 1, qualifiers: { note: ['first'] } }
    const clipsBoth: SourceFeature = { name: 'cutLR', type: 'misc_feature', start: left - 3, end: right + 3, strand: 1, qualifiers: {} }
    const a = entry('A', OH.A, insA, OH.B, 91, BSAI, [wholeInside, clipsLeft, clipsRight, clipsBoth])
    const product = productOf(solveRings(digests([a, dest('d', OH.A, OH.B, 11).part]), BSAI).rings[0], (o) => o, 'p')
    const named = (n: string) => product.features.find((f) => f.name === n)
    expect(named('whole')).toBeTruthy()
    expect(named('whole')!.notes.note).toEqual(['kept'])
    expect(named('cutL')).toBeUndefined()
    expect(named('<cutL')!.notes.note!.at(-1)).toMatch(/^Partial annotation: 16 of 21 bp are in this part; the original continues past its left end\.$/)
    expect(named('cutR>')!.notes.note).toHaveLength(2)
    expect(named('cutR>')!.notes.note![0]).toBe('first')
    expect(named('cutR>')!.notes.note!.at(-1)).toMatch(/past its right end\.$/)
    expect(named('<cutLR>')!.notes.note!.at(-1)).toMatch(/past both its ends\.$/)
  })

  it('turns the sign round with a part that lies reversed in the ring', () => {
    const left = 300 + 6 + 1
    const clipsLeft: SourceFeature = { name: 'cutL', type: 'CDS', start: left - 5, end: left + 15, strand: 1, qualifiers: {} }
    const parts = [entry('pre', OH.A, filler(80, 7), 'GGCT', 42), entry('mid', 'GGCT', filler(80, 6), 'AGCC', 41, BSAI, [clipsLeft]), entry('post', 'AGCC', filler(80, 8), OH.D, 43), dest('d', OH.A, OH.D, 6).part]
    const rings = solveRings(digests(parts), BSAI).rings
    const forward = rings.find((r) => !r.placements.find((p) => p.part.name === 'mid')!.flipped)!
    const turned = rings.find((r) => r.placements.find((p) => p.part.name === 'mid')!.flipped)!
    expect(productOf(forward, (o) => o, 'p').features.some((f) => f.name === '<cutL')).toBe(true)
    const t = productOf(turned, (o) => o, 'p')
    expect(t.features.some((f) => f.name === '<cutL')).toBe(false)
    expect(t.features.find((f) => f.name === 'cutL>')!.notes.note!.at(-1)).toMatch(/past its right end\.$/)
  })

  it('reads the ring in the direction of the system and starts it at its first overhang', () => {
    const parts = [entry('B', OH.B, filler(90, 81), OH.C, 81), entry('A', OH.A, filler(90, 82), OH.B, 82), entry('C', OH.C, filler(90, 83), OH.G, 83), dest('d', OH.A, OH.G, 10).part]
    const ring = solveRings(digests(parts), BSAI).rings[0]
    const oriented = orientRing(ring, overhangOrder(GREENGATE_SYSTEM))
    expect(oriented.placements[0].left).toBe(OH.A)
    expect(sameCircle(oriented.sequence, ring.sequence)).toBe(true)
  })
})
