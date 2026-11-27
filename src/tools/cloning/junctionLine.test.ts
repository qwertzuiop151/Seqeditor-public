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
import { ALL_SITES, randomDna } from './cloningTestSequences'

const mk = (n: string, len: number, s: number): CloningPart => ({ id: n, name: n, sequence: randomDna(len, s, ALL_SITES) })
function plan4(opt: PlanOptions, seed: number): { plan: CloningPlan; binding: Map<string, number>; parts: CloningPart[] } {
  const parts = [mk('P1', 900, seed), mk('P2', 700, seed + 1), mk('P3', 1100, seed + 2), mk('P4', 800, seed + 3)]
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
]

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
        const left = plan.amplicons.find((a) => a.name === j.leftPart)!.sequence.toUpperCase()
        const right = plan.amplicons.find((a) => a.name === j.rightPart)!.sequence.toUpperCase()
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

  it('a junction that ends at a reaction product says so instead of being left out', () => {
    const { plan, binding } = plan4({ chemistry: 'hybrid' }, 13)
    const results = plan.junctions.map((j) => junctionLine(plan, j, binding))
    expect(results.length).toBe(plan.junctions.length)
    for (const m of results.filter((r) => !r.ok)) expect(m.ok === false && m.reason.length > 0).toBe(true)
  })
})
