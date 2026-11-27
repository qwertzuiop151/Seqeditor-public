// The global GC window of the codon repair (side finding of the review of cs1-08): repair() mended the positional violations first and went to the global GC only when none was left, so a
// violation that no swap lowers (a run of Met codons, a repeat that has no synonym to break) kept the GC of the whole sequence out of its window for good, with the same shape as cs1-08: one
// stuck violation held back everything after it. Now, when no positional swap lowers anything, the global GC is repaired all the same, under the same bound on the work.
import { describe, expect, it } from 'vitest'
import { defaultConstraintSet, forbiddenMotifConstraint, repair, repeatConstraint, type ConstraintSet } from './constraints'
import { translate } from './geneticCode'
import { gcFractionOfLength as gcFraction } from '../../util/dna'

/** AT-rich codons of amino acids that have a synonym with more G/C (K, N, I, L, F, Y, E, D, Q, H), in a fixed pseudo-random order: no repeat of 15 bases is made of them. */
function atRichCodons(count: number, seed: number): string {
  const pool = ['AAA', 'AAT', 'ATT', 'TTA', 'TTT', 'TAT', 'GAA', 'GAT', 'CAA', 'CAT', 'ATA']
  let a = seed >>> 0
  let out = ''
  for (let i = 0; i < count; i++) {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    out += pool[Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * pool.length)]
  }
  return out
}

const MET_RUN = 'ATG'.repeat(9) // a 15-mer repeat that no swap can break: Met has one codon
const DNA = MET_RUN + atRichCodons(80, 5)
const set = (over: Partial<ConstraintSet> = {}): ConstraintSet => ({ gc: { gcMin: 0.3, gcMax: 0.6 }, positional: [repeatConstraint(15)], maxIterations: 1000, ...over })

describe('a positional violation that no swap lowers does not hold back the global GC', () => {
  it('premise: the repeat violations are all in the Met run, and the GC of the whole sequence is below the window', () => {
    const violations = repeatConstraint(15).violations(DNA)
    expect(violations.length).toBeGreaterThan(0)
    expect(violations.every((v) => v.start < MET_RUN.length)).toBe(true)
    expect(gcFraction(DNA)).toBeLessThan(0.3)
    // and no swap lowers them (the Met codons have no synonym): the repair without a GC window changes nothing and leaves every one of them, which is where the old repair stopped
    const withoutGc = repair(DNA, { gc: null, positional: [repeatConstraint(15)], maxIterations: 1000 }, {})
    expect(withoutGc.changedCodons).toBe(0)
    expect(withoutGc.unresolved).toHaveLength(violations.length)
  })

  it('the GC is raised into the window by synonymous swaps, the protein is the same, and only the stuck repeat is left', () => {
    const r = repair(DNA, set(), {})
    expect(gcFraction(r.dna)).toBeGreaterThanOrEqual(0.3)
    expect(r.unresolved.some((v) => v.kind === 'gc_global')).toBe(false)
    expect(translate(r.dna)).toBe(translate(DNA))
    expect(r.unresolved.length).toBeGreaterThan(0)
    expect(r.unresolved.every((v) => v.kind === 'repeat' && v.start < MET_RUN.length)).toBe(true)
    expect(r.changedCodons).toBeGreaterThan(0)
    expect(r.dna.slice(0, MET_RUN.length)).toBe(MET_RUN) // the Met codons stay
  })

  it('control: without the stuck repeat the same repair raises the GC (the path that existed)', () => {
    const free = atRichCodons(89, 5)
    const r = repair(free, set(), {})
    expect(gcFraction(r.dna)).toBeGreaterThanOrEqual(0.3)
    expect(r.unresolved).toEqual([])
  })

  it('a sequence whose GC is inside the window is not touched by the GC repair', () => {
    const inside = MET_RUN + 'GCT'.repeat(3) + 'GAA' + 'GGA' + 'CTG' + 'AAG' + 'GAT' + 'GCG' + 'GTT' + 'ACC' + 'TTC' + 'AGC' + 'CAC' + 'GAG' + 'CGT' + 'ATC' + 'TAC' + 'GCC'
    expect(gcFraction(inside)).toBeGreaterThanOrEqual(0.3)
    expect(gcFraction(inside)).toBeLessThanOrEqual(0.6)
    const r = repair(inside, set(), {})
    expect(r.unresolved.some((v) => v.kind === 'gc_global')).toBe(false)
    expect(translate(r.dna)).toBe(translate(inside))
  })

  it('the work stays bounded: each swap of the GC repair counts as one evaluation, so a budget stops it (the same bound as the positional repair)', () => {
    const budget = 12
    const r = repair(DNA, set({ maxEvaluations: budget }), {})
    expect(r.evaluations).toBeGreaterThanOrEqual(budget)
    expect(r.evaluations).toBeLessThanOrEqual(budget + 30)
    expect(r.unresolved.some((v) => v.kind === 'gc_global')).toBe(true) // stopped by the bound before the window was reached
    const free = repair(DNA, set({ maxEvaluations: undefined }), {})
    expect(free.unresolved.some((v) => v.kind === 'gc_global')).toBe(false)
    expect(free.evaluations).toBeGreaterThan(budget) // what the unbounded repair spends is what the bound cut
  })

  it('the default constraint set of the optimizer (all four constraints, the budget of 1500) raises the GC too, and the bound is not reached', () => {
    const cs = defaultConstraintSet('chloroplast')
    const r = repair(DNA, cs, {})
    expect(gcFraction(r.dna)).toBeGreaterThanOrEqual(cs.gc!.gcMin)
    expect(r.unresolved.some((v) => v.kind === 'gc_global')).toBe(false)
    expect(translate(r.dna)).toBe(translate(DNA))
    expect(r.evaluations).toBeLessThan(cs.maxEvaluations!)
  })

  it('the same input twice gives the same result and the same count (the bound is counted, not timed)', () => {
    const a = repair(DNA, set(), {})
    const b = repair(DNA, set(), {})
    expect(b.dna).toBe(a.dna)
    expect(b.evaluations).toBe(a.evaluations)
  })

  it('a GC swap that would create a forbidden site is not taken, the next one is: no round of "swap, mend, swap" (measured: hundreds of changed codons for a GC that did not move)', () => {
    // Lys codons AAA; AAA -> AAG raises the GC, and two of them next to each other are the listed site AAGAAG (the leftmost swap is the first the GC repair would take)
    const lys = 'AAA'.repeat(60)
    const cs: ConstraintSet = { gc: { gcMin: 0.1, gcMax: 0.6 }, positional: [forbiddenMotifConstraint(['AAGAAG'])], maxIterations: 1000, maxEvaluations: 1500 }
    const r = repair(lys, cs, {})
    expect(r.dna).not.toContain('AAGAAG')
    expect(r.unresolved).toEqual([])
    expect(gcFraction(r.dna)).toBeGreaterThanOrEqual(0.1)
    expect(translate(r.dna)).toBe(translate(lys))
    // every swap was taken once: no codon was changed back and forth (18 swaps of AAA to AAG are the 18 G of the 10 % of 180 bases)
    const changedCodons = [...Array(60).keys()].filter((i) => r.dna.slice(i * 3, i * 3 + 3) !== 'AAA').length
    expect(r.changedCodons).toBe(changedCodons)
    expect(r.changedCodons).toBe(18)
    expect(r.evaluations).toBeLessThan(500) // the round of "swap, mend, swap" spends all 1500
  })

  it('a locked codon is not swapped by the GC repair', () => {
    const locked = new Set<number>()
    for (let i = MET_RUN.length / 3; i < DNA.length / 3; i += 2) locked.add(i) // every second codon after the Met run
    const r = repair(DNA, set(), {}, locked)
    for (const i of locked) expect(r.dna.slice(i * 3, i * 3 + 3), `codon ${i}`).toBe(DNA.slice(i * 3, i * 3 + 3))
    expect(translate(r.dna)).toBe(translate(DNA))
  })
})
