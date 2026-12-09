// What a junction row draws of each oligo (issue #237): the whole oligo, to its last base, so that the arrowhead of a primer stands at its 3' end (before, an oligo was drawn only as far as its tail and ten bases of its
// annealing part: an oligo of 41 nt ended at 30 nt, one of 103 nt at 59 nt). Measured on three plans, among them the situation of the report, parts of AT-rich DNA (25 to 30 % G/C, like plant organelle DNA), whose primers
// are 50 to 116 nt: whatever is drawn is the oligo's own bases at the place they have in the product (the line is the end of the product on each side), so the bases are checked against the oligo and against the
// product, not against the drawing code.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { randomDna } from './cloningTestSequences'
import { isFailure, type CloningPlan, type CloningPart } from './cloningTypes'
import { junctionLine, JUNCTION_GAP, type JunctionLine } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning, type PlanOptions } from './planCloning'
import { planTemplates } from './planTemplates'
import { primersOfAmplicon } from './ampliconPrimers'

const atRich = (n: number, seed: number): CloningPart[] => [...Array(n).keys()].map((i) => ({ id: `a${i}`, name: `A${i}`, sequence: randomDna(1000, seed + i, [], 0.27).toUpperCase() }))
const ordinary: CloningPart[] = [2503, 1000, 911, 1004, 4713].map((bp, i) => {
  let x = 7000 + i * 131
  let sequence = ''
  for (let k = 0; k < bp; k++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    sequence += 'ACGT'[(x >> 16) % 4]
  }
  return { id: `o${i}`, name: `O${i}`, sequence }
})
const cases: { label: string; parts: CloningPart[]; options: PlanOptions }[] = [
  { label: 'five ordinary parts, Gibson (primers of 20 to 50 nt)', parts: ordinary, options: { chemistry: 'gibson', gibson: { stages: 'single' } } },
  { label: 'four AT-rich parts, Gibson (primers of 50 to 103 nt)', parts: atRich(4, 700), options: { chemistry: 'gibson', gibson: { stages: 'single' } } },
  { label: 'three AT-rich parts, Type IIS (oligos of more than 100 nt)', parts: atRich(3, 500), options: { chemistry: 'typeIIS', typeIIS: { stages: 'auto', enzymes: ['BsaI', 'BpiI', 'Esp3I', 'LguI', 'AarI'], candidates: true, overhangs: {} } } },
]

describe.each(cases)('the junction rows of $label', ({ parts, options }) => {
  const made = planCloning(parts, options)
  if (isFailure(made)) throw new Error(`set-up: no plan (${made.reason})`)
  const plan: CloningPlan = made
  const binding = bindingLengths(plan, planTemplates(plan, parts))
  const rows = plan.junctions.map((j) => {
    const r = junctionLine(plan, j, binding)
    if (!r.ok) throw new Error(r.reason)
    const left = plan.amplicons.find((a) => a.name === j.leftPart)!
    const right = plan.amplicons.find((a) => a.name === j.rightPart)!
    return { j, line: r.line, rev: primersOfAmplicon(plan, left).reverse!, fwd: primersOfAmplicon(plan, right).forward! }
  })
  const barOf = (line: JunctionLine, oligoSequence: string) => Object.values(line.features).find((f) => f.type === 'PCR_primer' && line.oligoOfBar[f.id].sequence === oligoSequence)!

  it('are drawn: the plan has junctions (control)', () => {
    expect(rows.length).toBeGreaterThan(1)
  })

  it('draw every oligo to its last base: the bar is as long as the oligo, and the bases under it are the oligo (forward) or its reverse complement (reverse)', () => {
    for (const { line, rev, fwd } of rows) {
      const barRev = barOf(line, rev.sequence)
      const barFwd = barOf(line, fwd.sequence)
      expect(barRev.end - barRev.start + 1, rev.name).toBe(rev.sequence.length)
      expect(barFwd.end - barFwd.start + 1, fwd.name).toBe(fwd.sequence.length)
      expect(line.sequence.slice(barRev.start, barRev.end + 1)).toBe(revComp(rev.sequence.toUpperCase()))
      expect(line.sequence.slice(barFwd.start, barFwd.end + 1)).toBe(fwd.sequence.toUpperCase())
    }
  })

  it('are the two oligos and the gap between them and nothing else: the line is the reverse complement of the reverse oligo, ten N, the forward oligo', () => {
    for (const { line, rev, fwd } of rows) expect(line.sequence).toBe(revComp(rev.sequence.toUpperCase()) + 'N'.repeat(JUNCTION_GAP) + fwd.sequence.toUpperCase())
  })

  it('end each oligo where its 3\' end is: the forward bar at the end of the line, the reverse bar at its start, and the pairing stretch runs to that end', () => {
    for (const { line, rev, fwd } of rows) {
      const barRev = barOf(line, rev.sequence)
      const barFwd = barOf(line, fwd.sequence)
      expect(barFwd.end).toBe(line.sequence.length - 1)
      expect(barRev.start).toBe(0)
      const annealed = (strand: 1 | -1, bar: typeof barRev) => Object.values(line.features).find((f) => f.name === 'annealed' && f.strand === strand && f.start >= bar.start && f.end <= bar.end)!
      expect(annealed(1, barFwd).end).toBe(barFwd.end)
      expect(annealed(-1, barRev).start).toBe(barRev.start)
    }
  })

  it('name the whole oligo in the note of its bar, as before', () => {
    for (const { line, rev, fwd } of rows) for (const o of [rev, fwd]) expect(barOf(line, o.sequence).notes?.note?.[0], o.name).toBe(`${o.sequence.length} nt, 5' to 3': ${o.sequence.toUpperCase()}`)
  })
})
