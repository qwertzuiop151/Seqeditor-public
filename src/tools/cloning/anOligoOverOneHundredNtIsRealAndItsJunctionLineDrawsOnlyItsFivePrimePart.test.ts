// The numbers behind an observation of 25.11.2026: the Custom cloning window said "Primer 20 is 106 nt (over 100)" while its junction lines drew every primer about 28 nt long. Measured on the list of eleven
// AT-rich parts of the review (dev/cloning/long-oligo-warning-against-drawn-length-at-rich-list-measure.mjs: Primer 20 is a tail of 18 nt and an annealing part of 88 nt, drawn as 18 + 10 = 28 nt) and
// on a short list here, so that the facts stay measured:
//   - the warning is RIGHT: the oligo the plan prescribes is that long (tail and annealing part make its bases, and the annealing part is a stretch of the molecule it is made for, found by plain string
//     search), the oligo table lists the same length, and the warning names the length of those bases;
//   - the junction line draws the 5' part of an oligo only, its tail and the first ANNEAL_SHOWN bases of the annealing part (so that a junction fits one row), and says the whole oligo in the note of its bar.
// The drawing does not say that an oligo goes on past the bar: that is a question of how the line looks, which is the user's decision, recorded in the Sonnet-only backlog.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'
import { junctionLine } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'

// three parts of AT-rich DNA (25 % G/C, like plant organelle DNA): no annealing part satisfies the rules at the length of an ordinary primer, so the planner takes long ones
const parts = [0, 1, 2].map((i) => ({ id: `p${i}`, name: `P${i}`, sequence: randomDna(300, 500 + i, [], 0.25).toUpperCase() }))
const made = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto', enzymes: ['BsaI', 'BpiI', 'Esp3I', 'LguI', 'AarI'], candidates: true, overhangs: {} } })
if (isFailure(made)) throw new Error(`set-up: no plan (${made.reason})`)
const plan = made
const longOnes = plan.primers.filter((p) => p.sequence.length > 100)
const templates = planTemplates(plan, parts)
const binding = bindingLengths(plan, templates)

describe('a plan of AT-rich parts prescribes oligos of more than 100 nt', () => {
  it('has one (control: this is the situation of the observation)', () => {
    expect(longOnes.length).toBeGreaterThan(0)
  })

  it('warns of each by the length of its bases, the length the oligo table lists', () => {
    for (const p of longOnes) expect(plan.warnings, p.name).toContain(`${p.name} is ${p.sequence.length} nt (over 100)`)
    // and of no oligo that is not over 100
    expect(plan.warnings.filter((w) => /nt \(over 100\)$/.test(w)).length).toBe(longOnes.length)
  })

  it('is the oligo that is warned of: its tail and its annealing part are its bases, and the annealing part is a stretch of its template', () => {
    for (const p of longOnes) {
      expect(p.sequence, p.name).toBe(p.tail + p.annealing)
      const amplicon = plan.amplicons.find((a) => a.primers.includes(p.name))!
      const template = parts.find((x) => x.id === amplicon.moleculeId)!.sequence
      // a forward oligo anneals with its 3' part to the top strand, a reverse oligo with its 3' part to the bottom strand (its annealing part is the reverse complement of a stretch of the top strand)
      expect(p.direction === 'forward' ? template.includes(p.annealing) : template.includes(revComp(p.annealing)), `${p.name}: the annealing part is no stretch of ${amplicon.moleculeId}`).toBe(true)
    }
  })
})

describe('the junction line draws the 5\' part of an oligo, not the whole of it', () => {
  const bars = plan.junctions.flatMap((j) => {
    const r = junctionLine(plan, j, binding)
    return r.ok ? Object.values(r.line.features).filter((f) => f.type === 'PCR_primer') : []
  })

  it('draws a bar of the oligo\'s tail and the first 10 bases of its annealing part, however long the oligo is', () => {
    for (const p of longOnes) {
      const mine = bars.filter((b) => b.name === p.name)
      expect(mine.length, `${p.name} is drawn on a junction line`).toBeGreaterThan(0)
      for (const b of mine) {
        const drawn = b.end - b.start + 1
        expect(drawn, p.name).toBe(p.tail.length + 10)
        expect(drawn, `${p.name} is drawn shorter than it is`).toBeLessThan(p.sequence.length)
      }
    }
  })

  it('names the whole oligo in the note of the bar: its length and its bases', () => {
    for (const p of longOnes) for (const b of bars.filter((x) => x.name === p.name)) expect(b.notes?.note?.[0], p.name).toBe(`${p.sequence.length} nt, 5' to 3': ${p.sequence.toUpperCase()}`)
  })

  it('draws the oligos of one plan at nearly one length whatever their lengths are (the observation: every primer looks alike)', () => {
    const drawn = new Set(bars.map((b) => b.end - b.start + 1))
    const real = new Set(plan.primers.map((p) => p.sequence.length))
    expect(Math.max(...drawn) - Math.min(...drawn), 'the bars differ by at most the difference of the tails').toBeLessThanOrEqual(Math.max(...plan.primers.map((p) => p.tail.length)) - Math.min(...plan.primers.map((p) => p.tail.length)))
    expect(Math.max(...real) - Math.min(...real), 'the oligos themselves differ by far more').toBeGreaterThan(30)
  })
})
