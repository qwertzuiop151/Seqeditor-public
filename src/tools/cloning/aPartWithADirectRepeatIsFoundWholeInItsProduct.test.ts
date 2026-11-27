// Where a molecule lies in its PCR product, when its middle 24 bases occur twice (whole-app review stage 2, package 6: cc2-07 and cui1-02). The stretch was anchored on the FIRST occurrence of the middle 24-mer in the
// product; for a part with a direct repeat (a unit of 200 bp twice, a microsatellite) that is the earlier copy, the stretch follows the wrong shift, "60 nt added" and "300 nt added" are bases the primers never
// added, and the annotations of the part are missing from the assembly map.
import { describe, expect, it } from 'vitest'
import { moleculeStretch } from './originStretch'
import { assemblyMapOfPlan } from './assemblyMap'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

describe('moleculeStretch', () => {
  const unit = randomDna(200, 5, ALL_SITES)
  const molecule = randomDna(60, 6, ALL_SITES) + unit + unit + randomDna(100, 7, ALL_SITES)
  const tailL = 'CCGGTTAACCGGTTAAGGCC'
  const tailR = 'TTGGCCAATTGGCCAAGGTT'

  it('set-up: the middle 24 bases of the molecule occur before its middle as well', () => {
    const mid = Math.floor((molecule.length - 24) / 2)
    expect(molecule.indexOf(molecule.slice(mid, mid + 24))).toBeLessThan(mid)
  })

  it('finds the whole molecule between the two tails, whichever copy of the repeat the anchor meets first', () => {
    const full = tailL + molecule + tailR
    expect(moleculeStretch(full, molecule, tailL.length, full.length - tailR.length)).toEqual({ start: tailL.length, end: tailL.length + molecule.length, shift: tailL.length })
  })

  it('and without bounds, where the tails differ from the neighbouring bases of the molecule', () => {
    const full = tailL + molecule + tailR
    const r = moleculeStretch(full, molecule)
    expect(r).not.toBeNull()
    expect(r!.shift).toBe(tailL.length)
    expect(r!.end - r!.start).toBeGreaterThanOrEqual(molecule.length)
  })

  it('a microsatellite in the middle of the molecule', () => {
    const micro = randomDna(200, 8, ALL_SITES) + 'CA'.repeat(40) + randomDna(240, 9, ALL_SITES)
    const full = tailL + micro + tailR
    const r = moleculeStretch(full, micro, tailL.length, full.length - tailR.length)
    expect(r).toEqual({ start: tailL.length, end: tailL.length + micro.length, shift: tailL.length })
  })

  it('a molecule without a repeat is found as before, and one that is not in the product is not found', () => {
    const plain = randomDna(300, 10, ALL_SITES)
    const full = tailL + plain + tailR
    expect(moleculeStretch(full, plain, tailL.length, full.length - tailR.length)).toEqual({ start: tailL.length, end: tailL.length + plain.length, shift: tailL.length })
    expect(moleculeStretch(tailL + tailR, plain)).toBeNull()
  })
})

describe('the assembly map of a part with a direct repeat', () => {
  // a part of 60 unique bases, a unit of 200 bp twice and 100 more bases, between two ordinary parts
  const unit = randomDna(200, 11, ALL_SITES)
  const rep = randomDna(60, 12, ALL_SITES) + unit + unit + randomDna(100, 13, ALL_SITES)
  const parts = [
    { id: 'A', name: 'A', sequence: randomDna(800, 14, ALL_SITES) },
    { id: 'Rep', name: 'Rep', sequence: rep },
    { id: 'C', name: 'C', sequence: randomDna(700, 15, ALL_SITES) },
  ]

  it('counts only the bases a primer put in front of or behind the part as added, and keeps its annotation', () => {
    const plan = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    const map = assemblyMapOfPlan(plan, 'map', [{ id: 'Rep', annotations: [{ name: 'mark', type: 'misc_feature', start: 480, end: 500, strand: 1, qualifiers: {} }] }])
    const amp = plan.amplicons.find((a) => a.moleculeId === 'Rep')!
    const fwd = plan.primers.find((p) => p.name === amp.primers[0])!
    const rev = plan.primers.find((p) => p.name === amp.primers[1])!
    const added = map.features.filter((f) => /^\d+ nt added$/.test(f.name) && (f.notes?.note ?? []).some((n) => /not part of Rep/.test(n))).reduce((t, f) => t + f.end - f.start + 1, 0)
    expect(added).toBe(fwd.tail.length + rev.tail.length)
    const mark = map.features.find((f) => f.name === 'mark')
    expect(mark).toBeDefined()
    // the part lies in its product at the place where the product holds its bases whole: the annotation (part bases 480 to 500) lies there
    let offset = 0
    for (const a of plan.amplicons) {
      if (a === amp) break
      offset += a.sequence.length + 10
    }
    expect(map.sequence.slice(mark!.start, mark!.end + 1)).toBe(rep.slice(480, 501))
    expect(mark!.start).toBeGreaterThanOrEqual(offset)
    expect(mark!.end).toBeLessThan(offset + amp.sequence.length)
  })
})
