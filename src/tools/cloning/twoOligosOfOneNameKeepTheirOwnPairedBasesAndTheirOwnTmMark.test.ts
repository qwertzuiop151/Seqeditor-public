// The bold bases of an oligo and the amber Tm mark belong to the oligo, not to its name (structure list, level G, G5). The names are the user's and two oligos of a plan may carry one (the
// window marks both and still lets it be), so the maps `bindingLengths` and `tmGaps` are keyed by what tells oligos apart: direction and bases (`oligoKey`). Keyed by name, two oligos shared one
// stretch of bold bases and one Tm mark, and the junction line drew one of them with the other's paired bases.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { primersOfAmplicon } from './ampliconPrimers'
import { bindingLength, bindingLengths, lowerTmOligos, oligoKey, pairedBases, tmGaps } from './cloningViewModel'
import { junctionLine } from './junctionLine'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { applyPrimerNames, primerKey } from './primerNames'
import { isFailure, type CloningPart, type CloningPlan, type DesignedPrimer } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

/** A plan of three parts in one Gibson reaction whose two oligos at the junction P1 | P2 pair a different number of bases with their templates (searched over seeds, so that the set-up is no one design). */
function junctionOfTwoOligosThatPairDifferently() {
  for (let seed = 1; seed < 200; seed++) {
    const parts: CloningPart[] = [800, 700, 900].map((len, k) => ({ id: `P${k + 1}`, name: `P${k + 1}`, sequence: randomDna(len, seed * 3 + k, ALL_SITES) }))
    const plan = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
    if (isFailure(plan)) continue
    const templates = planTemplates(plan, parts)
    const left = plan.amplicons.find((a) => a.name === 'P1')!
    const right = plan.amplicons.find((a) => a.name === 'P2')!
    const rev = primersOfAmplicon(plan, left).reverse!
    const fwd = primersOfAmplicon(plan, right).forward!
    const pairedRev = bindingLength(rev.sequence, rev.annealing.length, false, templates.get(left.moleculeId)!)
    const pairedFwd = bindingLength(fwd.sequence, fwd.annealing.length, true, templates.get(right.moleculeId)!)
    if (pairedRev !== pairedFwd) return { parts, plan, rev, fwd, pairedRev, pairedFwd }
  }
  throw new Error('set-up: no plan whose two oligos at the junction pair differently')
}

describe('two oligos of a plan that carry one name', () => {
  const { parts, plan, rev, fwd, pairedRev, pairedFwd } = junctionOfTwoOligosThatPairDifferently()
  const renamed = applyPrimerNames(plan, { [primerKey(rev.sequence)]: 'oDC100', [primerKey(fwd.sequence)]: 'oDC100' })
  const binding = bindingLengths(renamed, planTemplates(renamed, parts))

  it('set-up: both carry the name and pair a different number of bases', () => {
    expect(renamed.primers.filter((p) => p.name === 'oDC100')).toHaveLength(2)
    expect(pairedRev).not.toBe(pairedFwd)
  })

  it('each has its own entry in the binding lengths, each oligo of the plan has one', () => {
    expect(binding.size).toBe(renamed.primers.length)
    for (const p of renamed.primers.filter((x) => x.name === 'oDC100')) {
      const expected = p.direction === 'reverse' ? pairedRev : pairedFwd
      expect(pairedBases(binding, p), p.direction).toBe(expected)
    }
  })

  it('the junction line draws each of the two with the bases that pair for IT', () => {
    const j = renamed.junctions.find((x) => x.leftPart === 'P1' && x.rightPart === 'P2')!
    const line = junctionLine(renamed, j, binding)
    if (!line.ok) throw new Error(line.reason)
    const notes = Object.values(line.line.features)
      .filter((f) => f.name === 'annealed')
      .map((f) => f.notes!.note[0])
    expect(notes).toContain(`${pairedRev} nt of oDC100 pair with the template`)
    expect(notes).toContain(`${pairedFwd} nt of oDC100 pair with the template`)
  })

  it('every other oligo of the plan keeps the bases it paired before the two were named alike', () => {
    const before = bindingLengths(plan, planTemplates(plan, parts))
    for (const p of plan.primers) expect(binding.get(oligoKey(p)), p.name).toBe(before.get(oligoKey(p)))
  })
})

describe('the Tm mark of two oligos that carry one name', () => {
  const primer = (name: string, direction: 'forward' | 'reverse', sequence: string, tm: number | null): DesignedPrimer =>
    ({ name, direction, sequence, tm, annealing: sequence, tail: '', template: 'T', stage: 1, purpose: '', annealingGc: 10, clampGc: 3 }) as DesignedPrimer
  /** The PCR of two oligos: its product starts with the forward oligo and ends with the reverse complement of the reverse oligo, as a real one does. */
  const pcr = (name: string, f: DesignedPrimer, r: DesignedPrimer) => ({ name, primers: [f.name, r.name], sequence: f.sequence + 'GATTACAGATTACA' + revComp(r.sequence) })
  const xForward = primer('X', 'forward', 'ACGTACGTAGCTAGCTAGCATCGA', 50)
  const xReverse = primer('X', 'reverse', 'TTGACCATGCATGCAGGTCAAGTC', 62)
  const aReverse = primer('A-rev', 'reverse', 'CCATGGAATTCCGGTTAACCGGTA', 62)
  const bForward = primer('B-fwd', 'forward', 'GGATCCTTAAGGCCTTAAGGCTAC', 61)
  // PCR A: X (forward, 50) with A-rev (62): a gap of 12, the forward X is the lower one. PCR B: B-fwd (61) with X (reverse, 62): a gap of 1.
  const plan = { primers: [xForward, aReverse, bForward, xReverse], amplicons: [pcr('A', xForward, aReverse), pcr('B', bForward, xReverse)] } as unknown as CloningPlan

  it('set-up: two oligos are named X and they are two oligos', () => {
    expect(plan.primers.filter((p) => p.name === 'X')).toHaveLength(2)
    expect(oligoKey(xForward)).not.toBe(oligoKey(xReverse))
  })

  it('gives each its own gap, the one of the PCR it is in', () => {
    const gaps = tmGaps(plan)
    expect(gaps.get(oligoKey(xForward))).toBe(12)
    expect(gaps.get(oligoKey(aReverse))).toBe(12)
    expect(gaps.get(oligoKey(xReverse))).toBe(1)
    expect(gaps.get(oligoKey(bForward))).toBe(1)
  })

  it('marks only the oligo that is the lower one of a pair more than 8 degrees apart', () => {
    const marked = lowerTmOligos(plan)
    expect(marked.has(oligoKey(xForward))).toBe(true)
    expect(marked.has(oligoKey(xReverse))).toBe(false)
    expect(marked.size).toBe(1)
  })

  it('marks a gap of more than 8 degrees and not one of exactly 8, and nothing where an oligo has no Tm', () => {
    const lower = (a: number | null, b: number | null) => {
      const f = primer('f', 'forward', 'ACGTACGTAGCTAGCTAGCATCGA', a)
      const r = primer('r', 'reverse', 'TTGACCATGCATGCAGGTCAAGTC', b)
      return lowerTmOligos({ primers: [f, r], amplicons: [pcr('A', f, r)] } as unknown as CloningPlan).size
    }
    expect(lower(54, 62)).toBe(0)
    expect(lower(53.5, 62)).toBe(1)
    expect(lower(62, 53.5)).toBe(1)
    expect(lower(null, 62)).toBe(0)
    expect(lower(50, null)).toBe(0)
  })
})

describe('the readers of the maps', () => {
  it('look an oligo up by its key and never by its name', () => {
    for (const file of ['PlanResult.tsx', 'junctionLine.ts']) {
      const text = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
      expect(text, file).not.toMatch(/\b(binding|gaps|lowerTm)\.(get|has)\(\s*\w+\.name\s*\)/)
    }
  })
})
