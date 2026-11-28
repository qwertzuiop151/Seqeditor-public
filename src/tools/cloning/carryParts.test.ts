// Short parts (an RBS, a linker, a tag) are carried on the 5' tail of a neighbour's primer, not amplified. What has to hold: the construct
// is still the parts in the user's order, the carried bases are in the tail of the host's primer (and only there), nothing is amplified for
// a carried part, and the simulation of every reaction still gives the construct.
import { describe, expect, it } from 'vitest'
import { carriedVariants, canTakePrimers, minAmplifiableLength, tooShortToAmplify, unprimableButCarriable } from './carryParts'
import { planCloning } from './planCloning'
import { ALL_SITES, SITES, plant, randomDna, part } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { revComp } from '../../util/dna'

const planOf = (parts: CloningPart[], chemistry: 'typeIIS' | 'gibson' | 'hybrid'): CloningPlan => {
  const plan = planCloning(parts, { chemistry, typeIIS: {}, gibson: {}, hybrid: {} })
  if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' ; ')}`)
  return plan
}

describe('which parts are carried', () => {
  it('a part shorter than two annealing parts plus a margin is too short to amplify; the limit is 50 bp with the lab rules', () => {
    expect(minAmplifiableLength(DEFAULT_RULES)).toBe(50)
    const parts = [part('a', 49, 1), part('b', 50, 2), part('c', 400, 3)]
    expect([...tooShortToAmplify(parts)]).toEqual(['a'])
  })

  it('a part whose ends take no primer is named, but only when a tail can carry it', () => {
    const atRich = part('rbs', 60, 4, 0.1)
    const long = part('leader', 95, 5, 0.1)
    expect(canTakePrimers(atRich)).toBe(false)
    expect(canTakePrimers(part('gene', 300, 6))).toBe(true)
    const more = unprimableButCarriable([atRich, long, part('gene', 300, 6)], new Set())
    expect([...more]).toEqual(['rbs'])
  })
})

describe('every way to hand carried parts to their neighbours', () => {
  const four = [part('a', 300, 1), part('x', 30, 2), part('b', 300, 3), part('c', 300, 4)]
  it('a carried part between two hosts goes right first, then left', () => {
    const v = carriedVariants(four, new Set(['x']))
    expect(typeof v).not.toBe('string')
    if (typeof v === 'string') return
    expect(v.map((x) => x.carriedBy.map((c) => `${c.part}->${c.host}`).join())).toEqual(['x->b', 'x->a'])
    expect(v[0].parts.map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(v[0].members).toEqual([[0], [1, 2], [3]])
    expect(v[1].members).toEqual([[0, 1], [2], [3]])
  })
  it('the first part of the list can only be carried by its right neighbour and the last only by its left one', () => {
    const list = [part('first', 20, 1), part('b', 300, 2), part('c', 300, 3), part('last', 20, 4)]
    const v = carriedVariants(list, new Set(['first', 'last']))
    if (typeof v === 'string') throw new Error(v)
    expect(v).toHaveLength(1)
    expect(v[0].members).toEqual([[0, 1], [2, 3]])
  })
  it('a run of two is split at every point', () => {
    const list = [part('a', 300, 1), part('l', 20, 2), part('r', 20, 3), part('b', 300, 4)]
    const v = carriedVariants(list, new Set(['l', 'r']))
    if (typeof v === 'string') throw new Error(v)
    expect(v.map((x) => JSON.stringify(x.members)).sort()).toEqual([JSON.stringify([[0], [1, 2, 3]]), JSON.stringify([[0, 1, 2], [3]]), JSON.stringify([[0, 1], [2, 3]])].sort())
  })
  it('says so when every part is short, and when the short parts are too long for one neighbour', () => {
    expect(carriedVariants([part('a', 20, 1), part('b', 20, 2)], new Set(['a', 'b']))).toMatch(/every part is too short/)
    const list = [part('a', 300, 1), part('x', 60, 2), part('y', 60, 3), part('b', 300, 4)]
    const v = carriedVariants(list, new Set(['x', 'y']))
    // 120 bases on one side are over the limit, but 60 + 60 split across the two hosts is fine
    expect(typeof v).not.toBe('string')
    expect(carriedVariants([part('a', 300, 1), part('x', 60, 2), part('y', 60, 3), part('z', 60, 5), part('b', 300, 6)], new Set(['x', 'y', 'z']))).toMatch(/too long to be carried/)
    expect(carriedVariants([part('a', 300, 1), part('x', 60, 2)], new Set(['x']))).toMatch(/only one part is long enough/)
  })
})

describe('a plan with a carried part', () => {
  const rbs = 'AAGGAGGTATAATAATGAAAA' // 21 bp, AT-rich: no annealing part of its own
  const make = (): CloningPart[] => [part('promoter', 300, 11), { id: 'rbs', name: 'rbs', sequence: rbs }, part('gene', 700, 12), part('vector', 1200, 13)]

  for (const chemistry of ['typeIIS', 'gibson', 'hybrid'] as const) {
    it(`${chemistry}: the construct is the parts in order, the RBS is in a primer tail, and no PCR is made for it`, () => {
      const parts = make()
      const plan = planOf(parts, chemistry)
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.target).toBe(parts.map((p) => p.sequence).join(''))
      const members = plan.parts.flatMap((s) => s.members ?? [])
      expect(members.map((m) => m.name)).toEqual(['promoter', 'rbs', 'gene', 'vector'])
      expect(members.filter((m) => m.carried).map((m) => m.name)).toEqual(['rbs'])
      expect(plan.amplicons.some((a) => a.name === 'rbs')).toBe(false)
      // the carried bases stand in the tail of one primer, as they are (forward) or reverse complemented (reverse)
      const tails = plan.primers.map((p) => p.tail)
      expect(tails.some((t) => t.includes(rbs) || t.includes(revComp(rbs)))).toBe(true)
      for (const p of plan.primers) expect(p.sequence).toBe(p.tail + p.annealing)
    })
  }

  it('every junction says which part of the list it follows, and none follows the carried part when the carrier is on its far side', () => {
    const plan = planOf(make(), 'typeIIS')
    expect(plan.junctions.every((j) => j.afterPart !== undefined)).toBe(true)
    expect(new Set(plan.junctions.map((j) => j.afterPart)).size).toBe(plan.junctions.length)
  })

  it('a recognition site inside the carried part is found, and that enzyme is not used', () => {
    // the carried part holds GGTCTC, the site of BsaI; the other parts are made free of every site, so it is the one site in the construct
    const parts = [part('promoter', 300, 21), { id: 'rbs', name: 'rbs', sequence: 'AAGGAGGTCTCATATGAAAAAAAAAA' }, part('gene', 600, 22), part('vector', 1000, 23)]
    const plan = planOf(parts, 'typeIIS')
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.enzymes.find((e) => e.enzyme === 'BsaI')?.sitesInConstruct).toBe(1)
    // BsaI cannot join these in one tube (the site is in the construct), so no junction of the plan is cut by it
    expect(plan.junctions.length).toBeGreaterThan(0)
    expect(plan.junctions.filter((j) => j.enzyme === 'BsaI')).toEqual([])
  })

  it('a part that is long enough by size but whose ends take no primer is carried when nothing else works', () => {
    const parts = [part('promoter', 300, 31), part('leader', 60, 32, 0.1), part('gene', 700, 33), part('vector', 1200, 34)]
    const plan = planOf(parts, 'gibson')
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.parts.flatMap((s) => s.members ?? []).filter((m) => m.carried).map((m) => m.name)).toEqual(['leader'])
  })

  // INVERTED 28.10.2026 (the requirement turned, so the assertion did): this used to be a plan FAILURE ("no annealing part passes"). The lab's
  // G/C rules choose between candidates, they do not condemn a design, and the five verified Gibson builds miss them (pDC126's terminator has
  // no clamp of 3 G/C at either end), so the part is now planned and the primer says which rule it misses. With the misses refused, it still fails.
  it('a part that cannot be amplified and is too long to carry is planned with its G/C misses named', () => {
    const parts = [part('gene', 500, 41), part('leader', 95, 42, 0.1), part('vector', 1200, 43)]
    const plan = planCloning(parts, { chemistry: 'gibson', gibson: {} })
    expect(isFailure(plan)).toBe(false)
    if (!isFailure(plan)) {
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.warnings.join(' ')).toMatch(/G\/C \(minimum \d+\)/)
    }
  })

  it('the first and the last part of the list are carried by their neighbours without rotating the construct', () => {
    const parts: CloningPart[] = [{ id: 'kozak', name: 'kozak', sequence: 'GCCGCCACCATGG' }, part('gene', 600, 51), part('vector', 1100, 52), { id: 'tail', name: 'tail', sequence: 'GGATCCGCTAGCTAA' }]
    const plan = planOf(parts, 'typeIIS')
    expect(plan.target).toBe(parts.map((p) => p.sequence).join(''))
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('two parts are the minimum even after short parts are carried; a hybrid plan needs three molecules', () => {
    const parts: CloningPart[] = [part('gene', 500, 61), { id: 'rbs', name: 'rbs', sequence: rbs }, part('vector', 900, 62)]
    expect(isFailure(planCloning(parts, { chemistry: 'hybrid', hybrid: {} }))).toBe(true)
    expect(isFailure(planCloning(parts, { chemistry: 'gibson', gibson: {} }))).toBe(false)
  })

  it('a site planted at the junction between a carried part and its host does not break the plan', () => {
    const gene = plant(randomDna(500, 71, ALL_SITES), SITES.BsaI, 2)
    const parts: CloningPart[] = [part('promoter', 300, 72), { id: 'rbs', name: 'rbs', sequence: rbs }, { id: 'gene', name: 'gene', sequence: gene }, part('vector', 900, 73)]
    const plan = planOf(parts, 'gibson')
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  // An oligo of the lab is used as an outer primer where a part ends an arc of a two-step plan (an end that joins a neighbour inside the arc needs a tailed primer of its own).
  const gene = part('gene', 700, 81)
  const geneOligos = { fixedForward: gene.sequence.slice(0, 25), fixedForwardName: 'oGeneF', fixedReverse: revComp(gene.sequence.slice(-25)), fixedReverseName: 'oGeneR' }
  const twoStep = { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const } }

  it('an existing oligo is not used at the end of a part that carries bases (it was not made with them), where it is used at the other ends', () => {
    const vector = part('vector', 1100, 83)
    const vectorReverse = revComp(vector.sequence.slice(-25))
    // Two short parts side by side carry 75 bases, more than one neighbour may carry (70): linkerA rides on the promoter and linkerB on the gene, in no other way. The vector starts the list, so that
    // the first way the search cuts the three molecules is the arc (linkerB + gene, vector) and the single molecule (promoter + linkerA): the forward end of the gene, which carries linkerB, is an end of
    // the arc, where the lab's oligo would be used if it carried nothing.
    const linkerA = part('linkerA', 35, 84)
    const linkerB = part('linkerB', 40, 85)
    const parts: CloningPart[] = [{ ...vector, fixedReverse: vectorReverse, fixedReverseName: 'oVectorR' }, part('promoter', 300, 82), linkerA, linkerB, { ...gene, ...geneOligos }]
    const plan = planCloning(parts, twoStep)
    expect(isFailure(plan) ? plan.reason + ' | ' + plan.details.join(' | ') : '').toBe('')
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.parts.map((s) => (s.members ?? []).map((m) => m.name).join('+'))).toEqual(['vector', 'promoter+linkerA', 'linkerB+gene'])
    expect(plan.amplicons.map((a) => a.name)).toContain('linkerB + gene + vector')
    // the forward primer of the gene is a new one with linkerB in its tail, and the lab's forward oligo is not in the plan at all
    const left = plan.primers.find((x) => x.purpose.startsWith('linkerB + gene, left'))!
    expect(left.existing).toBeUndefined()
    expect(left.tail.includes(linkerB.sequence)).toBe(true)
    expect(plan.primers.some((x) => x.name === 'oGeneF')).toBe(false)
    // the end of the vector, which carries nothing, is the only end that uses an oligo of the lab
    expect(plan.primers.filter((x) => x.existing).map((x) => [x.name, x.sequence, x.tail])).toEqual([['oVectorR', vectorReverse, '']])
  })

  it('the other end of a part that carries bases at one end keeps the oligo of the lab', () => {
    // The RBS starts the list, so that no neighbour but the gene can carry it; the first way the search cuts the three molecules is the arc (promoter, rbs + gene) and the vector.
    const parts: CloningPart[] = [{ id: 'rbs', name: 'rbs', sequence: rbs }, { ...gene, ...geneOligos }, part('vector', 1100, 83), part('promoter', 300, 82)]
    // the gene (with the RBS) ends the arc promoter, rbs + gene: its reverse end is an end of the arc
    const plan = planCloning(parts, twoStep)
    expect(isFailure(plan) ? plan.reason + ' | ' + plan.details.join(' | ') : '').toBe('')
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    const used = plan.primers.filter((x) => x.existing)
    expect(used.map((x) => [x.name, x.sequence, x.tail])).toEqual([['oGeneR', geneOligos.fixedReverse, '']])
    expect(used[0].purpose.startsWith('rbs + gene, right')).toBe(true)
    // the forward end of the gene is inside the arc and carries the RBS: a primer of the plan, not the lab's oligo
    expect(plan.primers.some((x) => x.name === 'oGeneF')).toBe(false)
  })

  it('an overhang chosen for a junction of the user list is kept, also at the junction after a carried part, by the way of carrying that puts a junction there', () => {
    const parts = [part('promoter', 300, 91), { id: 'rbs', name: 'rbs', sequence: rbs }, part('gene', 700, 92), part('vector', 1100, 93)]
    const molecules = (p: CloningPlan) => p.parts.map((s) => (s.members ?? []).map((m) => m.name).join('+'))
    const free = planOf(parts, 'typeIIS')
    const after0 = free.junctions.find((j) => j.afterPart === 0)!
    // choose another overhang that also occurs near that junction: the one the free plan used is certainly usable
    const pinned = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { overhangs: { 0: after0.sequence } } })
    expect(isFailure(pinned)).toBe(false)
    if (!isFailure(pinned)) expect(pinned.junctions.find((j) => j.afterPart === 0)!.sequence).toBe(after0.sequence)
    // free, the gene carries the RBS on its forward primer (promoter | rbs + gene), so there is no junction after the RBS; a choice there is kept by the way that has one: the promoter carries the RBS
    expect(molecules(free)).toEqual(['promoter', 'rbs+gene', 'vector'])
    expect(free.junctions.find((j) => j.afterPart === 1)).toBeUndefined()
    const odd = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { overhangs: { 1: 'AAAA' } } })
    expect(isFailure(odd) ? odd.reason : '').toBe('')
    if (isFailure(odd)) return
    expect(molecules(odd)).toEqual(['promoter+rbs', 'gene', 'vector'])
    expect(odd.junctions.find((j) => j.afterPart === 1)!.sequence).toBe('AAAA')
    expect(odd.verification.circleEqualsTarget).toBe(true)
  })

  describe('a chosen overhang is kept or the plan says why not', () => {
    const parts = [part('promoter', 300, 91), { id: 'rbs', name: 'rbs', sequence: rbs }, part('gene', 700, 92), part('vector', 1100, 93)]

    it('every Type IIS junction lists the overhangs a window there can read, the chosen one among them', () => {
      const plan = planOf(parts, 'typeIIS')
      for (const j of plan.junctions) {
        expect(j.alternatives?.length).toBeGreaterThan(0)
        expect(j.alternatives).toContain(j.sequence)
      }
    })
    it('choosing another overhang from that list gives a plan that uses it', () => {
      const plan = planOf(parts, 'typeIIS')
      const j = plan.junctions.find((x) => (x.alternatives?.length ?? 0) > 1)!
      const other = j.alternatives!.find((o) => o !== j.sequence)!
      const pinned = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { overhangs: { [j.afterPart!]: other } } })
      expect(isFailure(pinned)).toBe(false)
      if (!isFailure(pinned)) expect(pinned.junctions.find((x) => x.afterPart === j.afterPart)!.sequence).toBe(other)
    })
    it('an overhang that occurs nowhere near the junction is refused, and the reason is the first thing said', () => {
      const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { overhangs: { 0: 'CCCC' } } })
      expect(isFailure(plan)).toBe(true)
      if (isFailure(plan)) expect(plan.reason).toMatch(/chosen overhang CCCC/)
    })
    it('a plan that joins the junction by an overlap does not pretend to keep an overhang chosen there', () => {
      const plan = planCloning(parts, { chemistry: 'hybrid', hybrid: { overhangs: { 0: 'CCCC' } } })
      expect(isFailure(plan)).toBe(true)
      if (isFailure(plan)) expect(plan.reason).toMatch(/cannot be kept/)
    })
  })
})
