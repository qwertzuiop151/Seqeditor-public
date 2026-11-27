// The names of the oligos of a plan: one rename of the plan, read everywhere. Checked on real plans of random parts: the oligo list, the PCRs, the
// steps and the warnings all carry the new name and none of them the old one, a name belongs to an oligo by its sequence, an existing oligo of the
// lab keeps its name, and a name that could not go into the oligo tables is found.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPrimerNames, cleanPrimerName, defaultPrimerNames, isDefaultPrimerName, loadPrimerNames, nameConflicts, primerKey, withPrimerName } from './primerNames'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const mk = (n: string, len: number, s: number): CloningPart => ({ id: n, name: n, sequence: randomDna(len, s, ALL_SITES) })
function planOf(chemistry: 'typeIIS' | 'gibson', seed: number): CloningPlan {
  const plan = planCloning([mk('A', 900, seed), mk('B', 700, seed + 1), mk('C', 800, seed + 2)], chemistry === 'typeIIS' ? { chemistry, typeIIS: { enzymes: ['SapI'] } } : { chemistry })
  if (isFailure(plan)) throw new Error(plan.reason)
  return plan
}

describe('naming the oligos of a plan', () => {
  for (const chemistry of ['typeIIS', 'gibson'] as const) {
    it(`${chemistry}: a name of its own holds in the oligo list, the PCRs, the steps and nowhere is the old one left`, () => {
      const plan = planOf(chemistry, 3)
      const first = plan.primers[0]
      const names = { [primerKey(first.sequence)]: 'oDC310' }
      const renamed = applyPrimerNames(plan, names)
      expect(renamed.primers[0].name).toBe('oDC310')
      expect(renamed.primers[0].sequence).toBe(first.sequence)
      // the others keep the planners' numbering
      for (let i = 1; i < plan.primers.length; i++) expect(renamed.primers[i].name).toBe(plan.primers[i].name)
      // every PCR that named the oligo names it by the new name
      for (let i = 0; i < plan.amplicons.length; i++) {
        const was = plan.amplicons[i].primers
        const now = renamed.amplicons[i].primers
        expect(now.map((n) => renamed.primers.some((p) => p.name === n))).toEqual([true, true])
        expect(now[0] === 'oDC310').toBe(was[0] === first.name)
        expect(now[1] === 'oDC310').toBe(was[1] === first.name)
      }
      // the steps name it too, and "Primer 1" is nowhere in them any more (while "Primer 10" would not have been touched)
      const stepText = renamed.stages.flatMap((s) => s.reactions.map((r) => r.text)).join(' | ')
      expect(stepText).toContain('oDC310')
      expect(stepText).not.toMatch(new RegExp(`\\b${first.name}\\b`))
      // nothing but names changed
      expect(renamed.target).toBe(plan.target)
      expect(renamed.junctions).toEqual(plan.junctions)
      expect(renamed.verification.circleEqualsTarget).toBe(plan.verification.circleEqualsTarget)
    })
  }

  it('returns the plan itself when no oligo has a name of its own, and ignores names of oligos that are not in the plan', () => {
    const plan = planOf('typeIIS', 5)
    expect(applyPrimerNames(plan, {})).toBe(plan)
    expect(applyPrimerNames(plan, { ACGTACGTACGTACGTACGT: 'oXYZ' })).toBe(plan)
  })

  it('swapping two numbers does not chain, and "Primer 1" does not eat "Primer 10"', () => {
    const plan = planOf('gibson', 7)
    const [a, b] = plan.primers
    const swapped = applyPrimerNames(plan, { [primerKey(a.sequence)]: b.name, [primerKey(b.sequence)]: a.name })
    expect(swapped.primers[0].name).toBe(b.name)
    expect(swapped.primers[1].name).toBe(a.name)
    // a plan with ten or more oligos: only whole names are replaced
    const big = { ...plan, primers: Array.from({ length: 12 }, (_, i) => ({ ...plan.primers[i % plan.primers.length], name: `Primer ${i + 1}`, sequence: plan.primers[i % plan.primers.length].sequence + 'A'.repeat(i) })), amplicons: [], stages: [{ stage: 1, reactions: [{ name: 'Tube A', text: 'Primer 1 + Primer 10 + Primer 11' }] }], warnings: [] } as CloningPlan
    const r = applyPrimerNames(big, { [primerKey(big.primers[0].sequence)]: 'oONE' })
    expect(r.stages[0].reactions[0].text).toBe('oONE + Primer 10 + Primer 11')
  })

  it('an existing oligo of the lab keeps its own name', () => {
    const plan = planOf('typeIIS', 9)
    const withExisting = { ...plan, primers: plan.primers.map((p, i) => (i === 0 ? { ...p, existing: true, name: 'oJF1519' } : p)) }
    const renamed = applyPrimerNames(withExisting, { [primerKey(withExisting.primers[0].sequence)]: 'oSHOULDNOT' })
    expect(renamed.primers[0].name).toBe('oJF1519')
  })

  it('a name is cleaned, and the numbering is told from a name of one\'s own', () => {
    expect(cleanPrimerName('  oDC   310 ')).toBe('oDC 310')
    expect(cleanPrimerName('   ')).toBe('')
    expect(isDefaultPrimerName('Primer 12')).toBe(true)
    expect(isDefaultPrimerName('oDC310')).toBe(false)
    expect(isDefaultPrimerName('Primer 1b')).toBe(false)
  })

  it('remembers what the planners called each oligo, to fall back to', () => {
    const plan = planOf('typeIIS', 11)
    const d = defaultPrimerNames(plan)
    for (const p of plan.primers) expect(d.get(primerKey(p.sequence))).toBe(p.name)
  })
})

describe('names that cannot go into the oligo tables', () => {
  it('finds two oligos of the plan with one name, case aside, and a name the tables hold with another sequence', () => {
    const plan = planOf('typeIIS', 13)
    const [a, b, c] = plan.primers
    const names = { [primerKey(a.sequence)]: 'oDC1', [primerKey(b.sequence)]: 'ODC1', [primerKey(c.sequence)]: 'oTAKEN' }
    const renamed = applyPrimerNames(plan, names)
    const clash = nameConflicts(renamed.primers, [{ name: 'oTAKEN', sequence: 'ACGTACGTACGTACGTACGTAC' }])
    expect([...clash.keys()].sort()).toEqual(['ODC1', 'oTAKEN'].sort())
    // the same name with the same sequence is the same oligo, not a conflict
    expect(nameConflicts(renamed.primers, [{ name: 'oTAKEN', sequence: c.sequence.toLowerCase() }]).has('oTAKEN')).toBe(false)
  })

  it('an existing oligo of the lab is never reported', () => {
    const plan = planOf('typeIIS', 15)
    const withExisting = { ...plan, primers: plan.primers.map((p, i) => (i === 0 ? { ...p, existing: true, name: 'oJF1519' } : p)) }
    expect(nameConflicts(withExisting.primers, [{ name: 'oJF1519', sequence: 'TTTTTTTTTTTTTTTTTTTTTT' }]).size).toBe(0)
  })
})

describe('the names are remembered', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('a name is kept by sequence, an empty name takes it out, and the oldest go past the limit', () => {
    let names = withPrimerName({}, 'acgtacgtacgtacgtacgt', ' oDC310 ')
    expect(names).toEqual({ ACGTACGTACGTACGTACGT: 'oDC310' })
    expect(loadPrimerNames()).toEqual(names)
    names = withPrimerName(names, 'ACGTACGTACGTACGTACGT', '')
    expect(names).toEqual({})
    expect(loadPrimerNames()).toEqual({})
    // 320 different sequences are named one after the other: the 300 newest are kept, o20 to o319, the 20 oldest go
    for (let i = 0; i < 320; i++) names = withPrimerName(names, 'A'.repeat(20) + 'C'.repeat(i % 7) + 'G'.repeat(Math.floor(i / 7) + 1), `o${i}`)
    expect(Object.keys(names)).toHaveLength(300)
    expect(Object.values(names)).toEqual(Array.from({ length: 300 }, (_, k) => `o${k + 20}`))
    // what is stored is what is returned
    expect(Object.values(loadPrimerNames())).toEqual(Object.values(names))
  })

  it('what is stored but is not a name by sequence is not loaded', () => {
    localStorage.setItem('seqeditor.customCloning.primerNames.v1', JSON.stringify({ ACGT: 'o1', 'not a sequence': 'o2', ACGTT: 42, GGGG: '   ' }))
    expect(loadPrimerNames()).toEqual({ ACGT: 'o1' })
  })
})
