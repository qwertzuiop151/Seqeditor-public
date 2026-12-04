// The junction lines: the two ends that meet at a junction, N between them, every oligo drawn as far as it is shown. Read the way a person would:
// what is under a feature is what it names, the two ends carry the overhang the plan chose, "annealed" is exactly what pairs with the template,
// and no junction is dropped without a word.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { JUNCTION_GAP, junctionLine, type JunctionFeature } from './junctionLine'
import { bindingLengths, oligoKey } from './cloningViewModel'
import { planCloning, type PlanOptions } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { part } from './cloningTestSequences'

function plan4(opt: PlanOptions, seed: number): { plan: CloningPlan; binding: Map<string, number>; parts: CloningPart[] } {
  const parts = [part('P1', 900, seed), part('P2', 700, seed + 1), part('P3', 1100, seed + 2), part('P4', 800, seed + 3)]
  const plan = planCloning(parts, opt)
  if (isFailure(plan)) throw new Error(plan.reason)
  return { plan, binding: bindingLengths(plan, planTemplates(plan, parts)), parts }
}
const under = (seq: string, f: JunctionFeature) => {
  const s = seq.slice(f.start, f.end + 1)
  return f.strand === -1 ? revComp(s) : s
}
/** Where a feature of an oligo starts, counted along the oligo from its 5' end. */
const oligoIndex = (pf: JunctionFeature, f: JunctionFeature) => (pf.strand === 1 ? f.start - pf.start : pf.end - f.end)

const CASES: [string, PlanOptions][] = [
  ['Type IIS, one step', { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI', 'BsaI'] } }],
  ['Type IIS, two steps', { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI', 'BsaI'], stages: 'two-step' } }],
  ['Gibson', { chemistry: 'gibson' }],
  ['Gibson, two steps', { chemistry: 'gibson', gibson: { stages: 'two-step' } }],
  ['Type IIS + Gibson', { chemistry: 'hybrid' }],
]

/**
 * The PCR products at the two sides of a junction, found the way a person reads the plan: the product named after the side, or, where the side is an arc of parts that a reaction joined (named after
 * them, "P1 + P2") and no PCR made it again, the product of its last part on the left of the junction and of its first part on the right.
 */
function productsAt(plan: CloningPlan, j: { leftPart: string; rightPart: string }) {
  const left = plan.amplicons.find((a) => a.name === j.leftPart) ?? plan.amplicons.find((a) => j.leftPart.endsWith(' + ' + a.name))
  const right = plan.amplicons.find((a) => a.name === j.rightPart) ?? plan.amplicons.find((a) => j.rightPart.startsWith(a.name + ' + '))
  return { left: left!.sequence.toUpperCase(), right: right!.sequence.toUpperCase(), arcs: (left!.name !== j.leftPart ? 1 : 0) + (right!.name !== j.rightPart ? 1 : 0) }
}

describe('one line per junction', () => {
  for (const [label, opt] of CASES) {
    it(`${label}: every junction has a line made of the ends of its two PCR products with N between`, () => {
      const { plan, binding } = plan4(opt, 5)
      expect(plan.junctions.length).toBeGreaterThan(0)
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        expect(r.ok, `${label} ${j.leftPart} | ${j.rightPart}`).toBe(true)
        if (!r.ok) continue
        const { sequence } = r.line
        const { left, right } = productsAt(plan, j)
        const gapAt = sequence.indexOf('N'.repeat(JUNCTION_GAP))
        expect(gapAt).toBeGreaterThan(0)
        expect(left.endsWith(sequence.slice(0, gapAt))).toBe(true)
        expect(right.startsWith(sequence.slice(gapAt + JUNCTION_GAP))).toBe(true)
      }
    })

    it(`${label}: the 5' part of each oligo is drawn, its site/overhang/overlap stretches lie where the oligo says, and no clamp or spacer is drawn`, () => {
      const { plan, binding } = plan4(opt, 7)
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) throw new Error(r.reason)
        const feats = Object.values(r.line.features)
        const primers = feats.filter((f) => f.type === 'PCR_primer')
        expect(primers.length).toBe(2)
        for (const f of feats) expect(['clamp', 'spacer', 'anneals', 'original sequence', 'added by primer']).not.toContain(f.name)
        for (const pf of primers) {
          const p = plan.primers.find((x) => x.name === pf.name)!
          const whole = p.sequence.toUpperCase()
          const drawn = pf.end - pf.start + 1
          expect(drawn, pf.name).toBeGreaterThanOrEqual(Math.min(p.sequence.length, p.tail.length + 10))
          const shown = whole.slice(0, drawn)
          expect(under(r.line.sequence, pf), pf.name).toBe(shown)
          expect(pf.notes?.note.join(' ')).toContain(whole)
          // every stretch that says what a part of the tail is for sits on exactly those bases of the oligo
          const stretches = feats.filter((f) => f.type === 'misc_feature' && f.name !== 'annealed' && f.start >= pf.start && f.end <= pf.end && f.strand === pf.strand)
          // an oligo with a tail has stretches that say what it is for; a plain Gibson oligo has none, only "annealed"
          if (p.tail.length) expect(stretches.length, pf.name).toBeGreaterThan(0)
          else expect(stretches.length, pf.name).toBe(0)
          for (const f of stretches) {
            // a stretch of the construct's own bases is named after its part ("P1, 3 nt") or "native, N nt", never "tail" (25.11.2026: it read as random nucleotides)
            expect(f.name, pf.name).toMatch(/^(.+ site|overhang|overlap \d+ nt|.+, \d+ nt)$/)
            expect(f.name, pf.name).not.toMatch(/^tail/i)
            const at = oligoIndex(pf, f)
            expect(under(r.line.sequence, f), `${pf.name} ${f.name}`).toBe(shown.slice(at, at + (f.end - f.start + 1)))
          }
        }
      }
    })

    it(`${label}: "annealed" is exactly what pairs with the template, from the 3' end of the oligo back`, () => {
      const { plan, binding } = plan4(opt, 17)
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) throw new Error(r.reason)
        const feats = Object.values(r.line.features)
        for (const pf of feats.filter((f) => f.type === 'PCR_primer')) {
          const p = plan.primers.find((x) => x.name === pf.name)!
          const whole = p.sequence.toUpperCase()
          const drawn = pf.end - pf.start + 1
          const paired = binding.get(oligoKey(p))!
          const ann = feats.filter((f) => f.name === 'annealed' && f.start >= pf.start && f.end <= pf.end && f.strand === pf.strand)
          expect(ann.length, pf.name).toBe(1)
          const a = ann[0]
          // it starts where the pairing starts and runs to the end of what is shown (the 3' side of the shown part)
          expect(oligoIndex(pf, a), pf.name).toBe(Math.max(0, whole.length - paired))
          expect(pf.strand === 1 ? a.end === pf.end : a.start === pf.start, pf.name).toBe(true)
          expect(under(r.line.sequence, a), pf.name).toBe(whole.slice(Math.max(0, whole.length - paired), drawn))
          // at least what the design chose is there (the design's annealing part is the minimum), never less
          expect(paired, pf.name).toBeGreaterThanOrEqual(p.annealing.length)
        }
      }
    })
  }

  it('Type IIS: an overhang inside the part pairs too, so the annealed stretch is longer than the annealing part of the design', () => {
    let extended = 0
    for (let seed = 1; seed <= 10; seed++) {
      const { plan, binding } = plan4({ chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } }, seed)
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) continue
        for (const pf of Object.values(r.line.features).filter((f) => f.type === 'PCR_primer')) {
          const p = plan.primers.find((x) => x.name === pf.name)!
          if (binding.get(oligoKey(p))! > p.annealing.length) extended++
        }
      }
    }
    expect(extended).toBeGreaterThan(0)
  })

  it('an oligo has one direction: one arrowhead at its 3′ end, never two, and none on the stretches that only say what a base is for', () => {
    for (const [label, opt] of CASES) {
      const { plan, binding } = plan4(opt, 21)
      for (const j of plan.junctions) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) throw new Error(r.reason)
        const feats = Object.values(r.line.features)
        for (const f of feats.filter((x) => x.type === 'PCR_primer')) expect(f.arrowheadType, `${label} ${f.name}`).toBe(f.strand === 1 ? 'TOP' : 'BOTTOM')
        for (const f of feats.filter((x) => x.type !== 'PCR_primer')) expect(f.arrowheadType, `${label} ${f.name}`).toBe('NONE')
      }
    }
  })

  it('Type IIS: both ends carry the overhang of the junction, and the enzyme of the junction is the one whose cuts are shown', () => {
    const { plan, binding } = plan4({ chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI', 'BsaI'] } }, 9)
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      expect(r.line.enzyme).toBe(j.enzyme)
      const overhangs = Object.values(r.line.features).filter((f) => f.name === 'overhang')
      expect(overhangs.length).toBe(2)
      for (const f of overhangs) expect(r.line.sequence.slice(f.start, f.end + 1), `${j.leftPart} | ${j.rightPart}`).toBe(j.sequence)
    }
  })

  it('Gibson: the overlap of the junction stands in both ends and no enzyme is named', () => {
    const { plan, binding } = plan4({ chemistry: 'gibson' }, 11)
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      expect(r.line.enzyme).toBeUndefined()
      const gapAt = r.line.sequence.indexOf('N'.repeat(JUNCTION_GAP))
      expect(r.line.sequence.slice(0, gapAt).includes(j.sequence)).toBe(true)
      expect(r.line.sequence.slice(gapAt + JUNCTION_GAP).includes(j.sequence)).toBe(true)
    }
  })

  // 04.12.2026: a junction with an arc on one side (parts that a Type IIS or a Gibson reaction joined first, so that no PCR product carries the name of the arc) had no line, only the sentence "No PCR product ends here"
  // (240 of the 540 junctions of 120 random plans, in Type IIS + Gibson and in Gibson in two steps). It has the line of every other junction now: the ends are those of the products of the parts of the arc that lie there.
  for (const [label, opt] of CASES.filter(([l]) => l === 'Type IIS + Gibson' || l === 'Gibson, two steps')) {
    it(`${label}: the junction between two arcs, or an arc and a part, has its line: the ends are those of the PCR products of the parts that lie at it, and the overlap stands in both`, () => {
      let withArc = 0
      for (const seed of [5, 7, 13, 17, 21, 33]) {
        const { plan, binding } = plan4(opt, seed)
        for (const j of plan.junctions) {
          const r = junctionLine(plan, j, binding)
          expect(r.ok, `${label} seed ${seed}: ${j.leftPart} | ${j.rightPart}`).toBe(true)
          if (!r.ok) continue
          const { left, right, arcs } = productsAt(plan, j)
          withArc += arcs
          const gapAt = r.line.sequence.indexOf('N'.repeat(JUNCTION_GAP))
          const leftEnd = r.line.sequence.slice(0, gapAt)
          const rightEnd = r.line.sequence.slice(gapAt + JUNCTION_GAP)
          expect(left.endsWith(leftEnd), `${label} seed ${seed}: left end of ${j.leftPart} | ${j.rightPart}`).toBe(true)
          expect(right.startsWith(rightEnd), `${label} seed ${seed}: right end of ${j.leftPart} | ${j.rightPart}`).toBe(true)
          // what joins the two ends is what the plan says: the overhang or the overlap stands in both of them (a wrong part of the arc would not carry it)
          expect(leftEnd.includes(j.sequence.toUpperCase()), `${label} seed ${seed}: ${j.kind} in the left end`).toBe(true)
          expect(rightEnd.includes(j.sequence.toUpperCase()), `${label} seed ${seed}: ${j.kind} in the right end`).toBe(true)
          // an overlap has no enzyme to tick; an overhang inside an arc names the enzyme that cuts it
          expect(r.line.enzyme).toBe(j.kind === 'overlap' ? undefined : j.enzyme)
        }
      }
      expect(withArc, `${label}: the seeds make plans with an arc at a junction`).toBeGreaterThan(0)
    })
  }

  it('the line of a junction between arcs names the parts at its ends, not the arcs: the bases an oligo carries are called after the part they come from', () => {
    for (const seed of [5, 7, 13]) {
      const { plan, binding } = plan4({ chemistry: 'hybrid' }, seed)
      for (const j of plan.junctions.filter((x) => x.leftPart.includes(' + ') || x.rightPart.includes(' + '))) {
        const r = junctionLine(plan, j, binding)
        if (!r.ok) throw new Error(r.reason)
        for (const f of Object.values(r.line.features)) expect(f.name, `${j.leftPart} | ${j.rightPart}`).not.toContain(' + ')
      }
    }
  })

  it('a side that is no PCR product and no arc of parts of one tube still says so instead of being left out', () => {
    const { plan, binding } = plan4({ chemistry: 'hybrid' }, 13)
    const j = { ...plan.junctions[0], leftPart: 'no such molecule' }
    const r = junctionLine(plan, j, binding)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.reason).toMatch(/No PCR product ends here/)
  })
})
