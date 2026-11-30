// Report of 29.11.2026 (screenshot of a Type IIS plan with the parts Promoter, CDS, Terminator and a 22 bp part EGFP-C that rides in the primer of Terminator): the oligo diagram of the junction
// "Terminator + EGFP-C | Promoter" called a stretch of 16 nt of the reverse primer "Promoter, 16 nt". Those bases are the bases of EGFP-C (the overhang lies inside it, and the oligo carries the bases in front
// of it), not of the neighbour on the other side of the junction. Every stretch of an oligo that is made of the construct's own bases is named after the part whose bases it is: the part of the user's list
// that holds those bases in the construct, the carried part, the part the oligo anneals to, or the neighbour where the overhang lies inside the neighbour.
// The check does not use the planner's coordinates: it takes the bases under each drawn stretch and looks for them in the sequence of the part the label names (the input of the test).
import { describe, expect, it } from 'vitest'
import { bindingLengths } from './cloningViewModel'
import { junctionLine, type JunctionFeature } from './junctionLine'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { part } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'

const planOf = (parts: CloningPart[]): CloningPlan => {
  const r = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['BsaI'] } })
  if (isFailure(r)) throw new Error(r.reason)
  return r
}

/** The bases under a drawn stretch: the line is the top strand of the construct, so these are the construct's own bases whichever way the oligo that carries them points. */
const under = (seq: string, f: JunctionFeature) => seq.slice(f.start, f.end + 1).toUpperCase()

/** The stretches of the construct's own bases that a junction line draws on its oligos: their label is "<part>, <n> nt". */
const ownStretches = (line: { sequence: string; features: Record<string, JunctionFeature> }) =>
  Object.values(line.features)
    .filter((f) => f.type === 'misc_feature')
    .map((f) => ({ f, m: /^(.+), (\d+) nt$/.exec(f.name) }))
    .filter((x): x is { f: JunctionFeature; m: RegExpExecArray } => !!x.m && !['overlap', 'anneals'].includes(x.m[1]))
    .map(({ f, m }) => ({ label: m[1], n: Number(m[2]), bases: under(line.sequence, f) }))

describe('the oligo diagram of a Type IIS junction whose molecule carries a short part', () => {
  const S = 'ATGGTCCTGCTGGAGTTCGTGA' // 22 bases: the short part EGFP-C of the screenshot
  const parts: CloningPart[] = [part('Promoter', 900, 5), part('CDS', 700, 6), part('Terminator', 1100, 7), { id: 'S', name: 'EGFP-C', sequence: S }]
  const plan = planOf(parts)
  const binding = bindingLengths(plan, planTemplates(plan, parts))
  const sequenceOf = (name: string) => parts.find((p) => p.name === name)?.sequence.toUpperCase()

  it('set-up: EGFP-C rides in the primer of Terminator and the last junction has the overhang inside it', () => {
    const molecule = plan.parts.find((p) => p.members?.some((m) => m.carried))
    expect(molecule?.members?.map((m) => m.name)).toEqual(['Terminator', 'EGFP-C'])
    const last = plan.junctions.find((j) => j.leftPart === 'Terminator + EGFP-C' && j.rightPart === 'Promoter')
    expect(last).toBeDefined()
    expect(last!.where).toMatch(/before the end of Terminator \+ EGFP-C/)
  })

  it('a stretch of 16 nt of the carried part is named EGFP-C, not Promoter', () => {
    const j = plan.junctions.find((x) => x.leftPart === 'Terminator + EGFP-C' && x.rightPart === 'Promoter')!
    const r = junctionLine(plan, j, binding)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const stretches = ownStretches(r.line)
    const carried = stretches.filter((s) => S.includes(s.bases) && s.bases.length >= 10)
    expect(carried.map((s) => s.label), JSON.stringify(stretches.map((s) => [s.label, s.n]))).toEqual(['EGFP-C'])
    expect(carried[0].n).toBe(16)
  })

  it('every stretch of the construct\'s own bases on every junction line is named after a part that holds those bases', () => {
    let checked = 0
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      expect(r.ok, `${j.leftPart} | ${j.rightPart}`).toBe(true)
      if (!r.ok) continue
      for (const s of ownStretches(r.line)) {
        const owner = sequenceOf(s.label)
        expect(owner, `${j.leftPart} | ${j.rightPart}: "${s.label}, ${s.n} nt" names no part of the list`).toBeDefined()
        if (s.bases.length >= 10) {
          checked++
          expect(owner!.includes(s.bases), `${j.leftPart} | ${j.rightPart}: the ${s.bases.length} bases called "${s.label}" are not in ${s.label}`).toBe(true)
        }
      }
    }
    expect(checked, 'stretches long enough to be told apart were checked').toBeGreaterThan(0)
  })
})
