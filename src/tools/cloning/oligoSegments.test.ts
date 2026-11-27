// An oligo read by what each base is for. Checked against the real plans: the pieces put the oligo back together, the pieces of a Type IIS
// tail are the enzyme's own geometry, and the part that anneals is what the design says it is.
import { describe, expect, it } from 'vitest'
import { bindingLengths, oligoKey, oligoSegments } from './cloningViewModel'
import { enzymeGeometry } from './enzymeGeometry'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })

describe('the roles of the bases of an oligo', () => {
  it('Type IIS: clamp, site, spacer and overhang come out of the enzyme geometry, in that order', () => {
    const parts = [part('A', 900, 81), part('B', 700, 82), part('C', 800, 83)]
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const g = enzymeGeometry('SapI')!
    const binding = bindingLengths(plan, planTemplates(plan, parts))
    for (const a of plan.amplicons) {
      for (const pn of a.primers) {
        const p = plan.primers.find((x) => x.name === pn)!
        const segs = oligoSegments(p, a.enzyme, binding.get(oligoKey(p))!)
        expect(segs.map((s) => s.text).join(''), pn).toBe(p.sequence.toUpperCase())
        const of = (role: string) => segs.filter((s) => s.role === role).map((s) => s.text).join('')
        expect(of('site'), pn).toBe(g.site)
        expect(of('spacer').length, pn).toBe(g.spacerLen)
        expect(of('overhang').length, pn).toBe(g.overhangLen)
        // the order along the oligo
        const order = segs.map((s) => s.role).filter((r, i, all) => all.indexOf(r) === i)
        expect(order.slice(0, 4), pn).toEqual(['clamp', 'site', 'spacer', 'overhang'])
        // what the design calls the annealing part is the template part; bases that pair carry on into the overhang only
        expect(segs.filter((s) => s.role === 'template').map((s) => s.text).join(''), pn).toBe(p.annealing.toUpperCase())
        const pairs = segs.filter((s) => s.binds).map((s) => s.text).join('')
        expect(pairs.length, pn).toBe(binding.get(oligoKey(p)))
        expect(p.sequence.toUpperCase().endsWith(pairs), pn).toBe(true)
      }
    }
  })

  it('Gibson: the tail is an overlap, the rest anneals, and an oligo without a tail is all template', () => {
    const parts = [part('A', 900, 91), part('B', 700, 92)]
    const plan = planCloning(parts, { chemistry: 'gibson' })
    if (isFailure(plan)) throw new Error(plan.reason)
    for (const p of plan.primers) {
      const segs = oligoSegments(p, undefined, p.annealing.length)
      expect(segs.map((s) => s.text).join(''), p.name).toBe(p.sequence.toUpperCase())
      expect(segs.filter((s) => s.role === 'overlap').map((s) => s.text).join(''), p.name).toBe(p.tail.toUpperCase())
      expect(segs.filter((s) => s.role === 'template').map((s) => s.text).join(''), p.name).toBe(p.annealing.toUpperCase())
      expect(segs.every((s) => !['clamp', 'site', 'spacer', 'overhang'].includes(s.role))).toBe(true)
    }
  })
})

describe('the words under a stretch of an oligo', () => {
  it('names what each stretch is for, with the enzyme in the site label', async () => {
    const { oligoSegmentLabel } = await import('./cloningViewModel')
    expect(oligoSegmentLabel({ text: 'GCTCTTC', role: 'site', binds: false }, 'SapI')).toBe('SapI site')
    expect(oligoSegmentLabel({ text: 'ACTG', role: 'clamp', binds: false }, 'SapI')).toBe('clamp')
    expect(oligoSegmentLabel({ text: 'ACGTACGTAC', role: 'template', binds: true }, undefined)).toBe('anneals 10 nt')
    expect(oligoSegmentLabel({ text: 'ACGTACGTAC', role: 'overlap', binds: false }, undefined)).toBe('overlap 10 nt')
  })
})
