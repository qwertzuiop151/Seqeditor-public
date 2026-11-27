// A short part that rides in a primer is part of the molecule that carries it (whole-app review stage 2, package 6: core [8], cc2-06, cc2-09).
//   [8]    Gibson: the reverse primer of "vector + RBS" has a tail of 54 nt, a 20 nt overlap and the 34 nt RBS. The assembly map said "900 of the 934 bp of vector + RBS" and "54 nt added" although the product holds
//          all 934 bp, dropped the annotation of the RBS, and the oligo diagram called all 54 nt "overlap".
//   cc2-06 Type IIS in two steps: the 30 bases of a carried part S, the last bases of the first-step chain "A + S", were drawn as "30 nt added ... not part of A + S".
//   cc2-09 the bar under the forward primer of "S + B", whose tail is S only, said "overlap 30 nt" where the overlap is 20 nt and carried by the neighbour's primer.
import { describe, expect, it } from 'vitest'
import { assemblyMapOfPlan, ASSEMBLY_MAP_SPACER } from './assemblyMap'
import { oligoSegmentLabel, oligoSegments } from './cloningViewModel'
import { outerNonNative } from './originStretch'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPlan } from './cloningTypes'

const RBS = 'AAGGAGATATACATATGAAAGCGATTTTTAAAGG' // 34 bases
const notesOf = (map: ReturnType<typeof assemblyMapOfPlan>, text: string) => map.features.filter((f) => (f.notes?.note ?? []).some((n) => n.includes(text)))
const planOf = (r: ReturnType<typeof planCloning>): CloningPlan => {
  if (isFailure(r)) throw new Error(r.reason)
  return r
}

describe('Gibson: a part carried by the reverse primer of its neighbour', () => {
  const vector = randomDna(900, 71, ALL_SITES)
  const gene = randomDna(700, 73, ALL_SITES)
  const term = randomDna(620, 74, ALL_SITES)
  const parts = [
    { id: 'vector', name: 'vector', sequence: vector },
    { id: 'RBS', name: 'RBS', sequence: RBS },
    { id: 'gene', name: 'gene', sequence: gene },
    { id: 'term', name: 'term', sequence: term },
  ]
  const plan = planOf(planCloning(parts, { chemistry: 'gibson', gibson: {} }))
  const molecule = vector + RBS
  const host = plan.amplicons.find((a) => a.name === 'vector + RBS')!
  const annotated = [
    { id: 'vector', annotations: [{ name: 'vector mark', type: 'misc_feature', start: 100, end: 140, strand: 1 as const, qualifiers: {} }] },
    { id: 'RBS', annotations: [{ name: 'RBS site', type: 'misc_feature', start: 4, end: 9, strand: 1 as const, qualifiers: {} }] },
  ]
  const map = assemblyMapOfPlan(plan, 'map', annotated)
  const rev = plan.primers.find((p) => p.template === 'vector + RBS' && p.direction === 'reverse')!
  const junction = plan.junctions.find((j) => j.leftPart === 'vector + RBS')!

  it('set-up: the RBS rides on the vector, and the product holds the whole molecule', () => {
    expect(host).toBeDefined()
    expect(host.sequence.includes(molecule)).toBe(true)
    expect(rev.tail.length).toBe(junction.sequence.length + RBS.length)
  })

  it('the map counts every base of the molecule as in the product', () => {
    expect(notesOf(map, `${molecule.length} of the ${molecule.length} bp of vector + RBS are in this product`)).toHaveLength(1)
  })

  it('the bases called "added" are the overlaps and nothing else', () => {
    const added = map.features.filter((f) => /^\d+ nt added$/.test(f.name) && (f.notes?.note ?? []).some((n) => /not part of vector \+ RBS/.test(n)))
    const fwd = plan.primers.find((p) => p.template === 'vector + RBS' && p.direction === 'forward')!
    expect(added.map((f) => Number(f.name.split(' ')[0])).sort((a, b) => a - b)).toEqual([fwd.tail.length - (fwd.carried ?? 0), rev.tail.length - (rev.carried ?? 0)].sort((a, b) => a - b))
    // the right one is the overlap with the gene, 20 nt: the carried RBS is not in it
    expect(added.some((f) => f.name === `${junction.sequence.length} nt added`)).toBe(true)
  })

  it('the annotation of the carried part is drawn at its bases', () => {
    const bar = map.features.find((f) => f.name === 'RBS site')
    expect(bar).toBeDefined()
    // where the RBS lies in the amplicon, found in the amplicon's sequence and not in the planner's bookkeeping (the map starts with the first amplicon, after it comes the N block)
    let offset = 0
    for (const a of plan.amplicons) {
      if (a === host) break
      offset += a.sequence.length + ASSEMBLY_MAP_SPACER
    }
    const at = host.sequence.indexOf(molecule) + vector.length
    expect(bar!.start).toBe(offset + at + 4)
    expect(bar!.end).toBe(offset + at + 9)
  })

  it('the oligo diagram says overlap for the overlap and "native" for the carried bases (the construct\'s own bases, not added ones: the word "tail" read as random nucleotides, 25.11.2026)', () => {
    const labels = oligoSegments(rev, undefined, rev.annealing.length).map((s) => oligoSegmentLabel(s, undefined))
    expect(labels).toEqual([`overlap ${junction.sequence.length} nt`, `native, ${RBS.length} nt`, `anneals ${rev.annealing.length} nt`])
    expect(outerNonNative(rev, undefined)).toBe(junction.sequence.length)
  })
})

describe('Gibson: the bar under the primer that carries a part in front of its host', () => {
  it('names the carried bases, not an overlap (the overlap of the junction before them is carried by the neighbour\'s primer)', () => {
    const parts = [
      { id: 'A', name: 'A', sequence: randomDna(400, 31, ALL_SITES) },
      { id: 'S', name: 'S', sequence: randomDna(30, 32, ALL_SITES) },
      { id: 'B', name: 'B', sequence: randomDna(450, 33, ALL_SITES) },
      { id: 'C', name: 'C', sequence: randomDna(380, 34, ALL_SITES) },
    ]
    const plan = planOf(planCloning(parts, { chemistry: 'gibson', gibson: {} }))
    // wherever S rides, the primer that carries it has it as the 3' end of its tail
    const carriers = plan.primers.filter((p) => (p.carried ?? 0) > 0)
    expect(carriers.length).toBeGreaterThan(0)
    for (const p of carriers) {
      expect(p.carried).toBe(30)
      const segs = oligoSegments(p, undefined, p.annealing.length)
      const last = segs.filter((s) => s.role !== 'template').at(-1)!
      expect(last.role).toBe('tail')
      expect(last.text).toHaveLength(30)
      // the tail of this primer is the carried part and nothing else: the overlap of the junction in front of it is carried by the primer of the neighbour
      expect(p.tail).toHaveLength(30)
      expect(segs.some((s) => s.role === 'overlap')).toBe(false)
    }
  })

  it('where the same primer carries the overlap of the junction as well, the overlap is the 5\' stretch, the carried bases follow it, and the overlap is the one the junction says', () => {
    // another set of parts (found by looking: here the overlap of the junction in front of the carried part rides on the primer that carries the part)
    const parts = [
      { id: 'A', name: 'A', sequence: randomDna(400, 41, ALL_SITES) },
      { id: 'S', name: 'S', sequence: randomDna(30, 42, ALL_SITES) },
      { id: 'B', name: 'B', sequence: randomDna(450, 43, ALL_SITES) },
      { id: 'C', name: 'C', sequence: randomDna(380, 44, ALL_SITES) },
    ]
    const plan = planOf(planCloning(parts, { chemistry: 'gibson', gibson: {} }))
    const junction = plan.junctions.find((j) => j.leftPart === 'A' && j.rightPart === 'S + B')!
    expect(junction.kind).toBe('overlap')
    let checked = 0
    for (const p of plan.primers.filter((x) => (x.carried ?? 0) > 0)) {
      const segs = oligoSegments(p, undefined, p.annealing.length)
      const overlap = segs.find((s) => s.role === 'overlap')
      if (!overlap) continue
      checked++
      expect(segs.map((s) => s.role)).toEqual(['overlap', 'tail', 'template'])
      expect(overlap.text).toBe(junction.sequence)
      expect(segs[1].text).toHaveLength(30)
      expect(p.tail).toBe(overlap.text + segs[1].text)
    }
    expect(checked).toBe(1)
  })
})

describe('Type IIS in two steps: a part carried at the end of a first-step chain', () => {
  const seqS = randomDna(30, 22, ALL_SITES)
  const parts = [
    { id: 'A', name: 'A', sequence: randomDna(400, 21, ALL_SITES) },
    { id: 'S', name: 'S', sequence: seqS },
    { id: 'B', name: 'B', sequence: randomDna(400, 23, ALL_SITES) },
    { id: 'C', name: 'C', sequence: randomDna(350, 24, ALL_SITES) },
  ]
  const annotated = [{ id: 'S', annotations: [{ name: 'RBS', type: 'misc_feature', start: 5, end: 20, strand: 1 as const, qualifiers: {} }] }]
  const plan = planOf(planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'two-step' } }))
  const host = plan.amplicons.find((a) => a.stage === 1 && a.name.split(' + ').includes('S'))!

  it('set-up: S is whole at one end of the chain product, with no site in its primer tail', () => {
    expect(host).toBeDefined()
    expect(host.sequence.startsWith(seqS) !== host.sequence.endsWith(seqS)).toBe(true)
  })

  it('no bar called "added" holds the bases of S', () => {
    const map = assemblyMapOfPlan(plan, 'two', annotated)
    const added = map.features.filter((f) => /^\d+ nt added$/.test(f.name))
    for (const f of added) expect(map.sequence.slice(f.start, f.end + 1)).not.toBe(seqS)
  })

  it('every base of every product is either one a primer added or one of the molecule it was made from', () => {
    const map = assemblyMapOfPlan(plan, 'two', annotated)
    let at = 0
    for (const a of plan.amplicons) {
      const inside = map.features.filter((f) => f.start >= at && f.end < at + a.sequence.length)
      const added = inside.filter((f) => /^\d+ nt added$/.test(f.name)).reduce((t, f) => t + f.end - f.start + 1, 0)
      const own = inside.map((f) => /^(\d+) of the \d+ bp of .* are in this product$/.exec(f.notes?.note?.[0] ?? '')).find((m) => m)
      expect(own, a.name).toBeTruthy()
      expect(added + Number(own![1]), a.name).toBe(a.sequence.length)
      at += a.sequence.length + ASSEMBLY_MAP_SPACER
    }
  })

  it('the annotation of S is on the map once for every amplicon that holds S', () => {
    const map = assemblyMapOfPlan(plan, 'two', annotated)
    const holding = plan.amplicons.filter((a) => a.sequence.includes(seqS)).length
    expect(holding).toBeGreaterThanOrEqual(2)
    expect(map.features.filter((f) => f.name === 'RBS')).toHaveLength(holding)
  })
})
