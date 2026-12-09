// A part of 71 up to 2 x 70 bases that no PCR makes (its ends take no primer: here it stands twice in the plasmid it is cut from, so no 3' end of it is unique) rides HALF ON EACH NEIGHBOUR: its first
// piece on the 5' tail of the reverse primer of the part before it, its second piece on the 5' tail of the forward primer of the part behind it, the junction of the two made AT the cut. The planner does
// it by itself (no choice); beyond 2 x 70 bases the plan says so with the number and offers the way that applies. Every claim is measured on the plans of both chemistries.
import { describe, expect, it } from 'vitest'
import { better, planCloning } from './planCloning'
import { canTakePrimers, carriedVariants, unprimableButSplittable } from './carryParts'
import { productOfPlan } from './cloningProduct'
import { assemblyMapOfPlan } from './assemblyMap'
import { carriedBy, carriedHosts, junctionsByPart } from './cloningViewModel'
import { ALL_SITES, part, randomDna, rc, sameWayOverlaps } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import type { PartAnnotation } from './partAnnotations'

/** A part that occurs twice in the circular source it is cut from: its template holds no unique 3' end of it, so no PCR makes it. */
function repeatedPart(name: string, len: number, seed: number, annotations?: PartAnnotation[]): CloningPart & { annotations?: PartAnnotation[] } {
  const x = randomDna(len, seed, ALL_SITES)
  const source = randomDna(1500, seed + 100, ALL_SITES) + x + randomDna(800, seed + 200, ALL_SITES) + x + randomDna(700, seed + 300, ALL_SITES)
  return { id: name, name, sequence: x, template: { sequence: source, circular: true, start: 1500 }, ...(annotations ? { annotations } : {}) }
}

const list = (x: CloningPart): CloningPart[] => [part('A', 600, 1), x, part('B', 600, 3), part('C', 600, 4)]
const plan = (parts: CloningPart[], chemistry: 'typeIIS' | 'gibson'): CloningPlan => {
  const p = planCloning(parts, { chemistry, typeIIS: { stages: 'single' }, gibson: { stages: 'single' } })
  if (isFailure(p)) throw new Error(`no plan: ${p.reason} | ${p.details.slice(0, 4).join(' | ')}`)
  return p
}
const piecesOf = (p: CloningPlan, id: string) => p.parts.flatMap((s) => s.members ?? []).filter((m) => m.id === id)

describe('the parts that are carried half on each neighbour', () => {
  it('are the parts of 71 up to 140 bases whose ends take no primer, and no others', () => {
    const gene = part('gene', 400, 6)
    expect(canTakePrimers(repeatedPart('X', 100, 5))).toBe(false)
    expect([...unprimableButSplittable([repeatedPart('X', 100, 5), gene], new Set())]).toEqual(['X'])
    expect([...unprimableButSplittable([repeatedPart('X', 140, 5), gene], new Set())]).toEqual(['X'])
    expect([...unprimableButSplittable([repeatedPart('X', 141, 5), gene], new Set())]).toEqual([])
    expect([...unprimableButSplittable([repeatedPart('X', 70, 5), gene], new Set())]).toEqual([]) // a part of 70 is carried on ONE neighbour (unprimableButCarriable)
    expect([...unprimableButSplittable([part('P', 100, 7), gene], new Set())]).toEqual([]) // a part that takes primers is a PCR part as ever
    expect([...unprimableButSplittable([{ ...repeatedPart('X', 100, 5), madeBy: 'overlap' as const }, gene], new Set())]).toEqual([]) // a part made another way is never carried
  })

  it('are cut so that each neighbour carries at most 70 bases, the middle first, the pieces together the whole part', () => {
    const x = repeatedPart('X', 100, 5)
    const v = carriedVariants(list(x), new Set(['X']), false, new Set(['X']))
    if (typeof v === 'string') throw new Error(v)
    expect(v.length).toBeGreaterThan(1)
    const cuts = v.map((w) => w.parts[0].carriedRight![0].sequence.length)
    expect(cuts[0]).toBe(50)
    for (const w of v) {
      const [left, right] = [w.parts[0].carriedRight!, w.parts[1].carriedLeft!]
      expect(left).toHaveLength(1)
      expect(right).toHaveLength(1)
      expect(left[0].sequence + right[0].sequence).toBe(x.sequence)
      expect(left[0].sequence.length).toBeLessThanOrEqual(70)
      expect(right[0].sequence.length).toBeLessThanOrEqual(70)
      expect(left[0].piece).toEqual({ from: 0, whole: 100 })
      expect(right[0].piece).toEqual({ from: left[0].sequence.length, whole: 100 })
      // the molecule before ends INSIDE the part: no junction of the list lies at its end
      expect(w.endsInsidePart).toEqual([true, false, false])
      expect(w.members).toEqual([[0, 1], [1, 2], [3]])
    }
    expect(new Set(v.map((w) => w.key)).size).toBe(v.length)
  })

  it('need a neighbour on each side: a part at the start of the list is carried only round the origin', () => {
    const x = repeatedPart('X', 100, 5)
    const first = [x, part('A', 600, 1), part('B', 600, 3)]
    expect(carriedVariants(first, new Set(['X']), false, new Set(['X']))).toMatch(/too long to be carried in a primer \(more than 70 bases on one neighbour\)/)
    const round = carriedVariants(first, new Set(['X']), true, new Set(['X']))
    if (typeof round === 'string') throw new Error(round)
    expect(round.length).toBeGreaterThan(0)
  })
})

describe.each(['typeIIS', 'gibson'] as const)('%s: a part that no PCR makes', (chemistry) => {
  const annotated = repeatedPart('X', 100, 5, [{ name: 'across', type: 'misc_feature', start: 30, end: 70, strand: 1, qualifiers: { note: ['lies across the middle of the part'] } }])
  const p = plan(list(annotated), chemistry)

  it('has no PCR of its own and is carried by BOTH neighbours, in two pieces that make the whole part', () => {
    expect(p.amplicons.map((a) => a.moleculeId)).not.toContain('X')
    const pieces = piecesOf(p, 'X')
    expect(pieces).toHaveLength(2)
    expect(pieces.every((m) => m.carried)).toBe(true)
    expect(pieces[0]).toMatchObject({ from: 0, whole: 100 })
    expect(pieces[1].from).toBe(pieces[0].length)
    expect(pieces[0].length + pieces[1].length).toBe(100)
    expect(p.target.slice(pieces[0].start, pieces[0].start + 100)).toBe(annotated.sequence)
    expect(p.parts.map((s) => s.name)).toEqual(['A + X (1 of 2)', 'X (2 of 2) + B', 'C'])
    expect(carriedHosts(p).get('X')).toEqual(['A', 'B'])
    expect(carriedBy(p).get('X')).toBe('A and B')
  })

  it('puts the first piece on the reverse primer of the left neighbour and the second on the forward primer of the right one, up to the junction made at the cut', () => {
    const [a, b] = piecesOf(p, 'X')
    const cut = p.junctions.find((j) => /\(1 of 2\)/.test(j.leftPart))!
    // the junction is made AT the cut: its overhang window (Type IIS) or its overlap (Gibson) lies within the reach of the cut. The bases of the part before the junction are on the reverse primer of
    // the molecule before it, the bases from the junction on are on the forward primer of the molecule behind it.
    const beforeJunction = p.target.slice(a.start, cut.start)
    const fromJunction = p.target.slice(cut.start, b.start + b.length)
    const left = p.primers.filter((o) => o.direction === 'reverse' && o.purpose.startsWith('A + X (1 of 2)') && o.sequence.includes(rc(beforeJunction)))
    const right = p.primers.filter((o) => o.direction === 'forward' && o.purpose.startsWith('X (2 of 2) + B') && o.sequence.includes(fromJunction))
    expect(left).toHaveLength(1)
    expect(right).toHaveLength(1)
    expect(beforeJunction.length + fromJunction.length).toBe(a.length + b.length)
  })

  it('keeps every oligo within 120 nt and never puts two oligos the same way over the same bases', () => {
    for (const o of p.primers) expect(o.sequence.length, `${o.name} is ${o.sequence.length} nt`).toBeLessThanOrEqual(120)
    // each oligo over the finished construct by its 3' end (cloningTestSequences.ts): no two of one direction share more than the few bases that a spacer may by chance, or the window of a Type IIS overhang
    expect(sameWayOverlaps(p.primers, p.target, chemistry === 'typeIIS' ? 4 : 3)).toEqual([])
  })

  it('makes the junction at the cut and gives it to no junction of the list', () => {
    const cut = p.junctions.find((j) => /\(1 of 2\)/.test(j.leftPart) && /\(2 of 2\)/.test(j.rightPart))!
    expect(cut.afterPart).toBeUndefined()
    // the junctions that remain are after the parts of the list that end a molecule: B (index 2) and C (index 3); none after A or X (they lie inside a carried run)
    expect([...junctionsByPart(p).keys()].sort()).toEqual([2, 3])
    expect(cut.kind).toBe(chemistry === 'gibson' ? 'overlap' : 'overhang')
  })

  it('writes the part ONCE in the product, over its whole length, with the feature that lies across the cut whole', () => {
    const product = productOfPlan(p, 'product', [], [{ id: 'X', annotations: annotated.annotations }])
    const bars = product.features.filter((f) => f.name === 'X')
    expect(bars).toHaveLength(1)
    expect(bars[0].end - bars[0].start + 1).toBe(100)
    const across = product.features.filter((f) => f.name === 'across')
    expect(across).toHaveLength(1)
    expect(across[0].start).toBe(bars[0].start + 30)
    expect(across[0].end).toBe(bars[0].start + 70)
    expect(product.sequence.slice(across[0].start, across[0].end + 1)).toBe(annotated.sequence.slice(30, 71))
  })

  it('shows the feature across the cut in BOTH products of the assembly map, each cut to the bases of its product', () => {
    const map = assemblyMapOfPlan(p, 'map', [{ id: 'X', annotations: annotated.annotations }])
    const names = map.features.filter((f) => /across/.test(f.name)).map((f) => f.name)
    // one piece of the feature in each of the two products that carry the part; each is marked as partial (it goes on past the cut)
    expect(names).toHaveLength(2)
    expect(names.some((n) => n.endsWith('>'))).toBe(true)
    expect(names.some((n) => n.startsWith('<'))).toBe(true)
  })
})

describe('where the plans of two ways to cut a part rank alike', () => {
  // two plans as the ranking reads them: clean, one circle, no problems, two oligos; what differs is the longest oligo and the oligo bases in all
  const plansOf = (lengths: number[], split: boolean) =>
    ({
      parts: [{ members: [split ? { whole: 100, from: 0 } : {}] }],
      primers: lengths.map((n) => ({ sequence: 'A'.repeat(n) })),
      verification: { circleEqualsTarget: true, problems: [] },
    }) as unknown as CloningPlan

  it('prefers the plan whose longest oligo is shorter, although it has more oligo bases in all (the two primers then carry the same load)', () => {
    const [a, b] = [plansOf([110, 80], true), plansOf([100, 100], true)]
    expect(better(a, b)).toBe(b)
    expect(better(b, a)).toBe(b)
  })

  it('keeps the old tie where no part is carried half on each neighbour: the plan with fewer oligo bases in all', () => {
    const [a, b] = [plansOf([110, 80], false), plansOf([100, 100], false)]
    expect(better(a, b)).toBe(a)
    expect(better(b, a)).toBe(a)
  })
})

describe('a part beyond what two neighbours carry', () => {
  // Such a part was refused ("too long to be carried on the primers of its neighbours", with the way that applies offered). Since 08.12.2026 (issues #243 and #240) it is amplified with the best primers its
  // ends have, and each says how many sites its 3' end matches: a part of a mitogenome lies in a repeat and is amplified all the same.
  it('is amplified, and its primers say that their 3′ ends match 2 sites of the template', () => {
    const p = plan(list(repeatedPart('X', 141, 5)), 'typeIIS')
    expect(p.amplicons.map((a) => a.moleculeId)).toContain('X')
    const ofX = p.primers.filter((q) => q.template === 'X')
    expect(ofX).toHaveLength(2)
    expect(ofX.every((q) => /its 3′ end matches 2 sites of the template \(last 12 nt, both strands\)/.test(q.warning ?? ''))).toBe(true)
    expect(p.parts.flatMap((s) => s.members ?? []).filter((m) => m.id === 'X').every((m) => !m.carried)).toBe(true)
  })

  it('cannot keep an overhang chosen for the junction after a part that two neighbours carry, and says so: where the part is amplified instead, the overhang is not found at its real junction', () => {
    // the junction after the part lies inside the second piece, in the molecule of the neighbour behind it: a chosen overhang there is no junction of the plan where the part is carried in halves.
    // The last attempt (issues #243 and #240) amplifies the part with the primers of its shared ends, and names what it finds there; what the carried way found stays in the details.
    const parts = list(repeatedPart('X', 100, 5))
    const free = plan(parts, 'typeIIS')
    const afterX = free.junctions.find((j) => j.leftPart.startsWith('X (2 of 2)'))!
    const pinned = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single', overhangs: { 1: afterX.sequence } } })
    if (!isFailure(pinned)) throw new Error('a plan')
    expect(pinned.reason).toMatch(/the chosen overhang [ACGT]{4} cannot be used at the junction X \| B with BsaI/)
    expect(pinned.details.join(' | ')).toMatch(/without a shared 3′ end: .*cannot be kept: that junction lies inside a short part carried in a primer/)
  })
})
