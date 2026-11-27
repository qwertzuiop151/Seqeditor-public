// Which bases of an oligo pair with the template: the bold part of an oligo in the Custom cloning window. Measured against a brute-force
// reading of the template (the longest 3' stretch of the oligo that occurs on it), not against the design's own annealing part.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { bindingLength, bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
const longestSuffixOn = (primer: string, strand: string, floor: number): number => {
  for (let k = primer.length; k >= floor; k--) if (strand.includes(primer.slice(primer.length - k))) return k
  return floor
}

describe('how far an oligo really pairs with its template', () => {
  it('extends over native bases of the tail, stops at the first base that is not', () => {
    const tpl = randomDna(400, 5, ALL_SITES)
    const anneal = tpl.slice(100, 124)
    const spacer = tpl[96] === 'A' ? 'C' : 'A' // a spacer that is not the template base in front of the window
    const tail = 'ACTGGCTCTTC' + spacer + tpl.slice(97, 100) // clamp, site, spacer, then three native bases
    const seq = tail + anneal
    expect(bindingLength(seq, anneal.length, true, { seq: tpl, circular: false })).toBe(anneal.length + 3)
    // reverse primer: it pairs with the bottom strand, the same bases read on the reverse complement
    const rev = revComp(tpl.slice(200, 224)) // 5' to 3' of an oligo whose 3' end is at 200
    const revSeq = revComp(tpl.slice(224, 227)) + rev
    expect(bindingLength(revSeq, rev.length, false, { seq: tpl, circular: false })).toBe(rev.length + 3)
    // nothing native in the tail: the annealing part is all of it
    expect(bindingLength('GGGG' + anneal, anneal.length, true, { seq: tpl, circular: false })).toBeGreaterThanOrEqual(anneal.length)
  })

  it('reads across the origin of a circular template', () => {
    const tpl = randomDna(300, 9, ALL_SITES)
    const anneal = tpl.slice(0, 22)
    const seq = 'ACTGGCTCTTC' + tpl.slice(-4) + anneal // the four native bases lie behind the origin
    expect(bindingLength(seq, anneal.length, true, { seq: tpl, circular: true })).toBe(anneal.length + 4)
    expect(bindingLength(seq, anneal.length, true, { seq: tpl, circular: false })).toBe(anneal.length)
  })

  it('agrees with a brute-force reading for every oligo of real plans, and differs from the annealing part where the tail is native', () => {
    let extended = 0
    for (const chemistry of ['typeIIS', 'gibson'] as const) {
      for (let seed = 1; seed <= 12; seed++) {
        const parts = [part('P1', 800 + seed * 7, seed * 3), part('P2', 650, seed * 3 + 1), part('P3', 1000, seed * 3 + 2)]
        const plan = planCloning(parts, chemistry === 'typeIIS' ? { chemistry, typeIIS: { enzymes: ['SapI'] } } : { chemistry })
        if (isFailure(plan)) continue
        const templates = planTemplates(plan, parts)
        const got = bindingLengths(plan, templates)
        for (const a of plan.amplicons) {
          const t = templates.get(a.moleculeId)!
          const [f, r] = a.primers
          for (const [pn, fwd] of [[f, true], [r, false]] as const) {
            const p = plan.primers.find((x) => x.name === pn)!
            const strand = (fwd ? t.seq : revComp(t.seq)).toUpperCase()
            const hay = t.circular ? strand + strand.slice(0, p.sequence.length) : strand
            const expected = longestSuffixOn(p.sequence.toUpperCase(), hay, p.annealing.length)
            expect(got.get(pn), `${chemistry} ${seed} ${pn}`).toBe(expected)
            expect(got.get(pn)!).toBeGreaterThanOrEqual(p.annealing.length)
            if (got.get(pn)! > p.annealing.length) extended++
          }
        }
      }
    }
    expect(extended).toBeGreaterThan(0)
  })
})
