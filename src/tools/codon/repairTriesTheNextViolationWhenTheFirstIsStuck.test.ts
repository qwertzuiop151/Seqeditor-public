// The repair of the codon optimizer works through the violations from the left (review finding cs1-08 = cs2-05). It looked at the LEFTMOST one only: when no single synonymous swap
// lowered the cost for it (a run of Met codons, a direct repeat that no swap can break, has no synonym to swap to), the whole repair stopped, and every later violation, a restriction site
// that one swap removes among them, stayed in the result and was reported as "not removable". Now the next violation is tried, and one that no swap lowered is not tried again until the
// codons it covers change.
import { describe, expect, it } from 'vitest'
import { defaultConstraintSet, forbiddenMotifConstraint, MAX_REPAIR_EVALUATIONS, repair, repeatConstraint, type ConstraintSet } from './constraints'
import { translate } from './geneticCode'
import { optimizeSequence } from './pipeline'
import { builtinTable } from './codonTables'

const cs = (motifs: string[], maxIterations = 1000): ConstraintSet => ({ gc: null, positional: [repeatConstraint(15), ...(motifs.length ? [forbiddenMotifConstraint(motifs, 'forbidden-site')] : [])], maxIterations })

// nine Met (ATG x 9: a 15-mer repeat no swap can break) then Lys-Ala-Ser spelled AAAGCTTCT, which holds the HindIII site AAGCTT
const STUCK_FIRST = 'ATG'.repeat(9) + 'AAAGCTTCT' + 'GAAGAAGAAGAAGAAGAAGAA'
// the same with a Met run of 5: no repeat to get stuck on
const FREE = 'ATG'.repeat(5) + 'AAAGCTTCT' + 'GAAGAAGAAGAAGAAGAAGAA'

const sitesIn = (dna: string, motif: string) => forbiddenMotifConstraint([motif]).violations(dna).length

describe('a violation that no swap lowers does not stop the repair', () => {
  it('control: without the stuck repeat the HindIII site is removed, the protein is unchanged', () => {
    const r = repair(FREE, cs(['AAGCTT']), {})
    expect(sitesIn(FREE, 'AAGCTT')).toBeGreaterThan(0)
    expect(sitesIn(r.dna, 'AAGCTT')).toBe(0)
    expect(translate(r.dna)).toBe(translate(FREE))
  })

  it('premise: the leftmost violation is a repeat of Met codons, which have no synonym to swap to', () => {
    const first = [...repeatConstraint(15).violations(STUCK_FIRST), ...forbiddenMotifConstraint(['AAGCTT'], 'forbidden-site').violations(STUCK_FIRST)].sort((a, b) => a.start - b.start)[0]
    expect(first.kind).toBe('repeat')
    expect(first.start).toBeLessThan(STUCK_FIRST.indexOf('AAGCTT'))
  })

  it('with the stuck repeat in front the HindIII site is removed all the same, the protein unchanged, and only the repeat is left unresolved', () => {
    const r = repair(STUCK_FIRST, cs(['AAGCTT']), {})
    expect(sitesIn(r.dna, 'AAGCTT')).toBe(0)
    expect(translate(r.dna)).toBe(translate(STUCK_FIRST))
    expect(r.unresolved.length).toBeGreaterThan(0)
    expect(r.unresolved.every((v) => v.kind === 'repeat')).toBe(true)
    expect(r.changedCodons).toBeGreaterThan(0)
  })

  it('a sequence of nothing but stuck violations ends in one pass: 300 Met codons, 885 repeat violations, no swap anywhere', () => {
    const dna = 'ATG'.repeat(300)
    // the passes are counted by the scans the constraint is asked for: one that finds the violations of the pass, one for the list of those that are left; a repair that went on would scan again
    let scans = 0
    const repeat = repeatConstraint(15)
    const counting: ConstraintSet['positional'][number] = { violations: (d) => (scans++, repeat.violations(d)) }
    const r = repair(dna, { gc: null, positional: [counting], maxIterations: 1000 }, {})
    expect(r.dna).toBe(dna)
    expect(r.changedCodons).toBe(0)
    expect(scans).toBe(2)
  })

  it('the work is bounded, counted and not timed: with a budget the repair spends no more than it (plus the swaps of one violation), the same for the same input', () => {
    // 100 copies of a 30 bp unit: hundreds of repeats, each fixable by a swap; the repair used to stop after the first 49, and without a bound goes on for some 16,000 evaluations
    const unit = 'GAAGAAAAATTTGAAGATCCTAAAGATTTA'
    const dna = unit.repeat(40)
    const budget = 60
    const set: ConstraintSet = { gc: null, positional: [repeatConstraint(15)], maxIterations: 1000, maxEvaluations: budget }
    const a = repair(dna, set, {})
    const b = repair(dna, set, {})
    expect(a.evaluations).toBeGreaterThanOrEqual(budget)
    expect(a.evaluations).toBeLessThanOrEqual(budget + 30) // one violation's synonyms are tried to the end
    expect(a).toEqual(b)
    expect(translate(a.dna)).toBe(translate(dna))
    // without the bound it goes on for more
    expect(repair(dna, { ...set, maxEvaluations: undefined }, {}).evaluations).toBeGreaterThan(budget + 30)
  })

  it('the window\'s default set carries the bound, and a coding sequence with an avoid list stays far below it (12 to 202 evaluations measured at 3,000 bp)', () => {
    expect(defaultConstraintSet('chloroplast').maxEvaluations).toBe(MAX_REPAIR_EVALUATIONS)
    const rnd = (() => {
      let a = 7
      return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
    })()
    const aa = 'ACDEFGHIKLMNPQRSTVY'
    const protein = 'M' + Array.from({ length: 299 }, () => aa[Math.floor(rnd() * aa.length)]).join('')
    const base = defaultConstraintSet('chloroplast')
    const constraints = { ...base, positional: [...base.positional, forbiddenMotifConstraint(['GAATTC', 'GGATCC', 'AAGCTT', 'CTCGAG'], 'forbidden-site')] }
    const r = optimizeSequence({ sequence: protein, isProtein: true, table: builtinTable('chloroplast'), strategy: 'max_cai', seed: null, constraints, context: 'chloroplast' })
    expect(r.repairEvaluations).toBeLessThan(MAX_REPAIR_EVALUATIONS / 5)
    expect(r.outputProtein).toBe(protein)
  })

  it('locked codons stay: a site over a locked codon is left, and the repair goes on to the next site', () => {
    const dna = 'ATG' + 'AAAGCTTCT' + 'GAAGAAGAAGAAGAAGAAGAA' + 'AAAGCTTCT'
    const lockedFirst = new Set([1, 2, 3]) // the codons of the first site
    const r = repair(dna, cs(['AAGCTT']), {}, lockedFirst)
    expect(r.dna.slice(0, 12)).toBe(dna.slice(0, 12))
    expect(sitesIn(r.dna, 'AAGCTT')).toBe(1)
    expect(translate(r.dna)).toBe(translate(dna))
  })
})
