// Gaps in the tests of constraints.ts that the mutation test of the codon core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id of
// dev/whole-app-review/stage2/package6/mutation-test/mutations-codon-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { forbiddenMotifConstraint, homopolymerConstraint, localGcConstraint, repair, repeatConstraint } from './constraints'

describe('cod-03: a run of exactly the limit is no violation, one base more is, for every one of the four bases', () => {
  for (const base of 'ACGT') {
    it(`${base}`, () => {
      const neighbour = base === 'C' ? 'G' : 'C'
      const c = homopolymerConstraint(9)
      expect(c.violations(neighbour + base.repeat(9) + neighbour), 'a run of 9').toEqual([])
      const ten = c.violations(neighbour + base.repeat(10) + neighbour)
      expect(ten, 'a run of 10').toHaveLength(1)
      expect([ten[0].start, ten[0].end]).toEqual([1, 11])
    })
  }
})

describe('cod-04: a direct repeat that fills a sequence of exactly twice its length', () => {
  it('two copies of a 15-mer and nothing else: the second copy is the one repeat', () => {
    const unit = 'ACGTTGCAAGCTTCA'
    const v = repeatConstraint(15).violations(unit + unit)
    expect(v.map((x) => [x.start, x.end])).toEqual([[15, 30]])
  })

  it('one base shorter than twice the length cannot hold two copies: no violation', () => {
    expect(repeatConstraint(15).violations('ACGTTGCAAGCTTCA' + 'ACGTTGCAAGCTTC')).toEqual([])
  })
})

describe('cod-05: the repeat whose second copy is the LAST bases of the sequence', () => {
  it('is found, with its start at length minus the repeat length', () => {
    const unit = 'ACGTTGCAAGCTTCA'
    const dna = unit + 'GATTACAGGTCCATTCAGGATCC' + unit
    expect(repeatConstraint(15).violations(dna).map((v) => v.start)).toEqual([dna.length - 15])
  })
})

describe('cod-08, cod-09: the local GC window', () => {
  const gc = (n: number, len: number) => 'G'.repeat(n) + 'A'.repeat(len - n)

  it('a window of exactly the minimum or exactly the maximum is inside; one G/C less or more is outside', () => {
    const c = localGcConstraint(50, 0.1, 0.8)
    expect(c.violations(gc(5, 50)), 'exactly 10 %').toEqual([])
    expect(c.violations(gc(4, 50)), '8 %').toHaveLength(1)
    expect(c.violations(gc(40, 50)), 'exactly 80 %').toEqual([])
    expect(c.violations(gc(41, 50)), '82 %').toHaveLength(1)
  })

  it('the LAST window is looked at: a poor stretch in the last 50 bases of a sequence of 53 is found', () => {
    // 6 G first: the window 0..49 holds 12 % and the window 3..52 holds 3 of 50 = 6 %
    const dna = 'GGGGGG' + 'A'.repeat(47)
    const v = localGcConstraint(50, 0.1, 0.8).violations(dna)
    expect(v).toHaveLength(1)
    expect(v[0].end).toBe(53)
  })
})

describe('cod-11: the bound on the work of a repair is spent when it is reached, not one step after', () => {
  // two EcoRI sites in frame (Glu-Phe), far apart, each fixed by one synonymous swap; protein: E F A A A A A E F A A A
  const dna = 'GAATTC' + 'GCT'.repeat(5) + 'GAATTC' + 'GCT'.repeat(3)
  const set = (over: object) => ({ gc: null, positional: [forbiddenMotifConstraint(['GAATTC'])], maxIterations: 1000, ...over })

  it('with exactly the evaluations one fix cost, the repair stops after that fix and leaves the second site, reported', () => {
    const one = repair(dna, set({ maxIterations: 1 }), {})
    expect(one.changedCodons).toBe(1)
    expect(one.evaluations).toBeGreaterThan(0)
    const bounded = repair(dna, set({ maxEvaluations: one.evaluations }), {})
    expect(bounded.changedCodons).toBe(1)
    expect(bounded.evaluations).toBe(one.evaluations)
    expect(bounded.unresolved).toHaveLength(1)
    const free = repair(dna, set({}), {})
    expect(free.changedCodons).toBe(2)
    expect(free.unresolved).toEqual([])
  })
})

describe('cod-15: a violation ends at the end of its last codon, the codon after it is not one of its codons', () => {
  it('the swap that mends the site is in the site\'s own codons even when a swap in the next codon would lower the cost more', () => {
    // GAA TTC = the EcoRI site (positions 0..5); AAA x4 = a run of 12 A that the swap of any one of its codons (AAA -> AAG) brings under the limit of 9
    const dna = 'GAATTC' + 'AAA'.repeat(4)
    const cs = { gc: null, positional: [forbiddenMotifConstraint(['GAATTC']), homopolymerConstraint(9)], maxIterations: 1 }
    const r = repair(dna, cs, {})
    expect(r.changedCodons).toBe(1)
    expect(r.dna.slice(0, 6)).not.toBe('GAATTC') // the site is mended first: it is the leftmost violation
    expect(r.dna.slice(6)).toBe('AAA'.repeat(4)) // and the run of A, which begins where the site ends, is left for the next turn
  })
})

describe('cod-19: the global GC repair prefers the codon with the higher weight', () => {
  it('raising the GC of Leu codons by one swap takes the synonym of the highest weight, not the lowest', () => {
    // Leu: TTA has no G/C; its synonyms TTG (1), CTT (1), CTC (2), CTA (1), CTG (2)
    const weights = { TTG: 1, CTT: 0.8, CTC: 0.5, CTA: 0.3, CTG: 0.2, TTA: 0.1 }
    const r = repair('TTA'.repeat(10), { gc: { gcMin: 0.05, gcMax: 0.6 }, positional: [], maxIterations: 1 }, weights)
    expect(r.changedCodons).toBe(1)
    expect(r.dna.slice(0, 3)).toBe('TTG')
  })
})

describe('cod-20: of two swaps that mend a violation equally well the one of the higher weight is taken', () => {
  it('the EcoRI site GAA TTC is mended in the codon whose synonym has the higher weight', () => {
    const cs = { gc: null, positional: [forbiddenMotifConstraint(['GAATTC'])], maxIterations: 1 }
    const dna = 'GAATTC' + 'GCT'.repeat(3)
    expect(repair(dna, cs, { GAG: 0.9, TTT: 0.1 }).dna.slice(0, 6)).toBe('GAGTTC')
    expect(repair(dna, cs, { GAG: 0.1, TTT: 0.9 }).dna.slice(0, 6)).toBe('GAATTT')
  })
})

describe('cod-14: a swap that does not lower the cost of the violation is no repair', () => {
  it('a violation that every synonymous swap leaves as it is (a motif of N matches anything) stays, and no codon is changed for nothing', () => {
    const dna = 'GAAGAAGAAGAAGAAGAA'
    const r = repair(dna, { gc: null, positional: [forbiddenMotifConstraint(['NNNNNN'])], maxIterations: 20 }, {})
    expect(r.changedCodons).toBe(0)
    expect(r.dna).toBe(dna)
    expect(r.unresolved.length).toBeGreaterThan(0)
  })
})

describe('cod-16: a GC swap that lands exactly on the minimum of the window is allowed', () => {
  it('6 Ala codons GCC (GC 100 %) and the window [17/18, 0.95]: one swap to GCT or GCA gives 17/18, which is inside', () => {
    const r = repair('GCC'.repeat(6), { gc: { gcMin: 17 / 18, gcMax: 0.95 }, positional: [], maxIterations: 10 }, {})
    expect(r.changedCodons).toBe(1)
    expect(r.unresolved).toEqual([])
  })
})
