// The switch of a Gibson junction (08.12.2026, "overhang auf linkem oder rechtem primer": on which amplicon the overlap goes): the plan puts the overlap, as a 5' tail, on the primer of the amplicon the user chose
// (`GibsonOptions.overlapOn`, keyed by the part the junction follows), reports on which amplicon it is and on which it could be (`Junction.overlapOn`, `Junction.canBeOn`), and refuses, with the reason, a choice
// it cannot keep. What a plan says is set against the sequences of the parts and the primers of the plan read directly, never against the planner's own bookkeeping of carriers.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { revComp } from '../../util/dna'

const gibson = (parts: CloningPart[], overlapOn?: Record<number, 'left' | 'right'>) => planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single', ...(overlapOn ? { overlapOn } : {}) } })
const planOf = (parts: CloningPart[], overlapOn?: Record<number, 'left' | 'right'>): CloningPlan => {
  const p = gibson(parts, overlapOn)
  if (isFailure(p)) throw new Error(`no plan: ${p.reason} | ${p.details.slice(0, 3).join(' | ')}`)
  return p
}

/** The sequence of a primer of the plan by the name the PCR of a part gives it. */
const primerOfPart = (plan: CloningPlan, partName: string, which: 0 | 1): string => {
  const amplicon = plan.amplicons.find((a) => a.name === partName)!
  return plan.primers.find((p) => p.name === amplicon.primers[which])!.sequence
}

/**
 * Where the overlap of the junction after part `u` is, read from the sequences: on the left amplicon it is the first bases of the right part, as the 5' end of the reverse primer (its reverse complement);
 * on the right amplicon it is the last bases of the left part, as the 5' end of the forward primer.
 */
function overlapIsOn(plan: CloningPlan, parts: CloningPart[], u: number, side: 'left' | 'right'): boolean {
  const j = plan.junctions.find((x) => x.afterPart === u)!
  const left = parts[u]
  const right = parts[(u + 1) % parts.length]
  const len = j.sequence.length
  if (side === 'left') return right.sequence.startsWith(j.sequence) && primerOfPart(plan, left.name, 1).startsWith(revComp(j.sequence))
  return left.sequence.endsWith(j.sequence) && primerOfPart(plan, right.name, 0).startsWith(j.sequence) && len > 0
}

describe('the overlap of a Gibson junction on the amplicon that was chosen', () => {
  const parts = ['A', 'B', 'C', 'D', 'E'].map((n, i) => part(n, 700 + i * 90, 301 + i * 3))

  it('is reported for every junction, with the sides it could be on, and what is reported is what the primers say', () => {
    const plan = planOf(parts)
    expect(plan.junctions).toHaveLength(5)
    for (const j of plan.junctions) {
      expect(j.kind).toBe('overlap')
      expect(['left', 'right']).toContain(j.overlapOn)
      expect(j.canBeOn).toContain(j.overlapOn)
      expect(overlapIsOn(plan, parts, j.afterPart!, j.overlapOn!), `junction after ${parts[j.afterPart!].name}`).toBe(true)
    }
    // on random parts both sides are possible nearly everywhere
    expect(plan.junctions.filter((j) => j.canBeOn?.length === 2).length).toBeGreaterThanOrEqual(4)
  })

  it('goes to the other amplicon when the other side is chosen: the overlap is on the primer of that amplicon, the circle is still the construct, and the other primer of the junction is plain', () => {
    const base = planOf(parts)
    for (const u of [0, 1, 2, 3, 4]) {
      const was = base.junctions.find((j) => j.afterPart === u)!.overlapOn!
      const other = was === 'left' ? 'right' : 'left'
      if (!base.junctions.find((j) => j.afterPart === u)!.canBeOn!.includes(other)) continue
      const plan = planOf(parts, { [u]: other })
      const j = plan.junctions.find((x) => x.afterPart === u)!
      expect(j.overlapOn, `junction ${u}`).toBe(other)
      expect(overlapIsOn(plan, parts, u, other), `junction ${u} read from the primers`).toBe(true)
      expect(overlapIsOn(plan, parts, u, was), `junction ${u}: not on the old side any more`).toBe(false)
      expect(plan.verification.circleEqualsTarget, `junction ${u}`).toBe(true)
      // the other junctions are untouched in their sides
      for (const k of plan.junctions) if (k.afterPart !== u) expect(k.overlapOn, `junction ${k.afterPart} beside ${u}`).toBe(base.junctions.find((x) => x.afterPart === k.afterPart)!.overlapOn)
    }
  })

  it('keeps several choices at once, each on its own junction', () => {
    const plan = planOf(parts, { 0: 'left', 1: 'right', 2: 'left', 3: 'right' })
    for (const [u, side] of [[0, 'left'], [1, 'right'], [2, 'left'], [3, 'right']] as const) expect(plan.junctions.find((j) => j.afterPart === u)!.overlapOn).toBe(side)
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('the choice does not change anything else of a plan whose junctions already were so: choosing what the plan chose gives the same plan', () => {
    const base = planOf(parts)
    const same = planOf(parts, Object.fromEntries(base.junctions.map((j) => [j.afterPart!, j.overlapOn!])))
    expect(same.primers.map((p) => p.sequence)).toEqual(base.primers.map((p) => p.sequence))
    expect(same.junctions.map((j) => j.sequence)).toEqual(base.junctions.map((j) => j.sequence))
  })
})

describe('a choice the plan cannot keep fails the plan and says why', () => {
  it('a part made by overlap extension keeps its overlap on its own outer primer: the other side is refused with that reason', () => {
    const source = part('Src', 3000, 401).sequence
    const x: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const parts = [part('A', 650, 402), x, part('B', 700, 403), part('C', 620, 404)]
    const base = gibson(parts)
    if (isFailure(base)) throw new Error(`no plan: ${base.reason}`)
    const j = base.junctions.find((q) => q.afterPart === 0)!
    // the junction between A and the tiled part: only one side is open
    expect(j.canBeOn).toHaveLength(1)
    const refused = gibson(parts, { 0: j.overlapOn === 'left' ? 'right' : 'left' })
    expect(isFailure(refused)).toBe(true)
    if (isFailure(refused)) expect(refused.reason + refused.details.join(' ')).toMatch(/the overlap chosen on the primer of .* cannot be made/)
  })

  it('with a short part carried in a primer, a choice is kept at the junctions that stay, and refused where no way of carrying keeps all of them', () => {
    const parts = [part('A', 700, 411), part('S', 30, 412), part('B', 800, 413), part('C', 650, 414)]
    // S rides on the primer of A (then the junction after S exists and the one after A does not) or on the primer of B (the other way round): each choice alone is kept by one of the two ways
    for (const [u, side] of [[0, 'left'], [0, 'right'], [1, 'left'], [1, 'right']] as const) {
      const kept = gibson(parts, { [u]: side })
      expect(isFailure(kept), `junction after ${parts[u].name}, ${side}`).toBe(false)
      if (!isFailure(kept)) expect(kept.junctions.find((q) => q.afterPart === u)!.overlapOn, `junction after ${parts[u].name}`).toBe(side)
    }
    // both at once: no way of carrying S has both junctions, so the plan is refused and says why
    const refused = gibson(parts, { 0: 'left', 1: 'left' })
    expect(isFailure(refused)).toBe(true)
    if (isFailure(refused)) expect(refused.reason + refused.details.join(' ')).toMatch(/cannot be kept/)
  })
})
