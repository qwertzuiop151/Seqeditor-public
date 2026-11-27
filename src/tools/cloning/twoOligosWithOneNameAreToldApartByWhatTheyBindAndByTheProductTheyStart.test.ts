// Two oligos that carry one name are two oligos (whole-app review stage 2, package 6: cc1b-06, cui1-06, cui1-07). The lab's tables are merged and a name can be typed twice; the window marks both
// ("Two of these oligos have this name") but the work done meanwhile must not mix them up.
//   cc1b-06 / cui1-06  the oligo that binds a part's end was found by name, so the one listed LAST under a name stood for all of them: the unrelated one became the part's forward oligo and the plan failed,
//                      and two oligos of the name that both hit the template dropped the right one.
//   cui1-07            junction lines, the assembly map and the PCR check looked a PCR's oligos up by name and got the first: "oDC100 is not at the start of the PCR product P2", 5 of 6 primer bars.
import { describe, expect, it } from 'vitest'
import { findExistingOligos } from './existingOligos'
import { primersOfAmplicon } from './ampliconPrimers'
import { assemblyMapOfPlan } from './assemblyMap'
import { junctionLine } from './junctionLine'
import { applyPrimerNames, primerKey } from './primerNames'
import { planCloning } from './planCloning'
import { bindingLengths, tmGaps } from './cloningViewModel'
import { planTemplates } from './planTemplates'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

describe('the existing oligo that binds a part\'s end', () => {
  const part = { id: 'A', name: 'A', sequence: randomDna(600, 701, ALL_SITES) }
  const binding = { name: 'T7_fwd', sequence: part.sequence.slice(0, 28) }
  const unrelated = { name: 'T7_fwd', sequence: randomDna(28, 702, ALL_SITES) }

  it('set-up: the unrelated oligo is nowhere in the part', () => {
    expect(part.sequence.includes(unrelated.sequence)).toBe(false)
  })

  it('is found whichever of two oligos of one name is listed first', () => {
    expect(findExistingOligos(part, [binding, unrelated]).forward).toBe(binding)
    expect(findExistingOligos(part, [unrelated, binding]).forward).toBe(binding)
  })

  it('and with two oligos of one name that both bind, each is counted for itself (the one that binds twice is no candidate, the other is)', () => {
    const twice = { name: 'T7_fwd', sequence: part.sequence.slice(100, 128) }
    const found = findExistingOligos({ ...part, sequence: part.sequence.slice(0, 300) + part.sequence.slice(100, 128) + part.sequence.slice(300) }, [binding, twice])
    // `twice` occurs twice in the part's own bases; `binding` occurs once, at the start
    expect(found.forward).toBe(binding)
  })
})

describe('two oligos of one plan that the user gave one name', () => {
  const parts = [
    { id: 'P1', name: 'P1', sequence: randomDna(800, 601, ALL_SITES) },
    { id: 'P2', name: 'P2', sequence: randomDna(700, 602, ALL_SITES) },
    { id: 'P3', name: 'P3', sequence: randomDna(900, 603, ALL_SITES) },
  ]
  const base = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
  if (isFailure(base)) throw new Error(base.reason)
  // the reverse oligo of P1 and the forward oligo of P2, the two oligos of the junction P1 | P2
  const a = base.amplicons.find((x) => x.name === 'P1')!
  const b = base.amplicons.find((x) => x.name === 'P2')!
  const revP1 = base.primers.find((p) => p.name === a.primers[1])!
  const fwdP2 = base.primers.find((p) => p.name === b.primers[0])!
  const renamed = applyPrimerNames(base, { [primerKey(revP1.sequence)]: 'oDC100', [primerKey(fwdP2.sequence)]: 'oDC100' })

  it('set-up: both carry the name now', () => {
    expect(renamed.primers.filter((p) => p.name === 'oDC100')).toHaveLength(2)
  })

  it('each PCR finds the oligo its product starts or ends with', () => {
    const left = primersOfAmplicon(renamed, renamed.amplicons.find((x) => x.name === 'P1')!)
    const right = primersOfAmplicon(renamed, renamed.amplicons.find((x) => x.name === 'P2')!)
    expect(left.reverse?.sequence).toBe(revP1.sequence)
    expect(right.forward?.sequence).toBe(fwdP2.sequence)
  })

  it('every junction line is drawn, and every oligo has its bar on the assembly map', () => {
    const binding = bindingLengths(renamed, planTemplates(renamed, parts))
    for (const j of renamed.junctions) {
      const r = junctionLine(renamed, j, binding)
      expect(r.ok ? '' : r.reason, `${j.leftPart} | ${j.rightPart}`).toBe('')
    }
    const map = assemblyMapOfPlan(renamed, 'map')
    expect(map.features.filter((f) => f.type === 'PCR_primer')).toHaveLength(renamed.primers.length)
  })

  it('the Tm gap of a PCR is the one between ITS two oligos', () => {
    const gaps = tmGaps(renamed)
    const plain = tmGaps(base)
    // P3 has no oligo of the shared name: its gap is what it was
    const c = renamed.amplicons.find((x) => x.name === 'P3')!
    expect(gaps.get(c.primers[0])).toBeCloseTo(plain.get(base.amplicons.find((x) => x.name === 'P3')!.primers[0])!, 9)
  })
})
