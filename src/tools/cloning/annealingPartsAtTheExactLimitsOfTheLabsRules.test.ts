// An annealing part that meets a rule of the lab EXACTLY is accepted: the rules are "at least" (minAnnealGc, clampGc) and "at most" (maxPrimerLen), not "more than" and "less than". Found by the mutation
// test of the Custom cloning core (stage 2, level D): refusing the part with exactly the minimum number of G/C was seen by no unit test and not by the gate against pydna.
import { describe, expect, it } from 'vitest'
import { fixedAnnealing, forwardAnnealing, reverseAnnealing } from './primerDesign'
import { randomDna } from './cloningTestSequences'
import { DEFAULT_RULES } from './cloningTypes'
import { revComp } from '../../util/dna'
import { gcCount } from '../../util/dna'

/** A template whose first minAnnealLen bases hold exactly minAnnealGc G/C, with at least clampGc of them in the last five (found by seed, so the bases are random but the counts are not). */
function templateAtTheLimit(): string {
  for (let seed = 1; seed < 5000; seed++) {
    const t = randomDna(300, seed)
    const first = t.slice(0, DEFAULT_RULES.minAnnealLen)
    if (gcCount(first) === DEFAULT_RULES.minAnnealGc && gcCount(first.slice(-5)) >= DEFAULT_RULES.clampGc) return t
  }
  throw new Error('set-up: no template at the limit')
}

describe('the annealing part of the shortest length', () => {
  it('with exactly the minimum number of G/C is the one chosen', () => {
    const t = templateAtTheLimit()
    const r = forwardAnnealing(t, 0, 25, DEFAULT_RULES)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.choice.annealing).toBe(t.slice(0, DEFAULT_RULES.minAnnealLen))
    expect(r.choice.annealingGc).toBe(DEFAULT_RULES.minAnnealGc)
  })

  it('may be the whole of a template that has no more bases than that: read from its first base forward and from its last base back', () => {
    let seed = 1
    let t = randomDna(DEFAULT_RULES.minAnnealLen, seed)
    while (gcCount(t) < DEFAULT_RULES.minAnnealGc || gcCount(t.slice(0, 5)) < DEFAULT_RULES.clampGc || gcCount(t.slice(-5)) < DEFAULT_RULES.clampGc) t = randomDna(DEFAULT_RULES.minAnnealLen, ++seed)
    const forward = forwardAnnealing(t, 0, 25, DEFAULT_RULES)
    const reverse = reverseAnnealing(t, t.length, 25, DEFAULT_RULES)
    expect(forward.ok && forward.choice.annealing).toBe(t)
    expect(reverse.ok && reverse.choice.annealing).toBe(revComp(t))
  })

  it('with one G/C fewer is not: the part grows until the rule holds', () => {
    const t = templateAtTheLimit()
    const rules = { ...DEFAULT_RULES, minAnnealGc: DEFAULT_RULES.minAnnealGc + 1 }
    const r = forwardAnnealing(t, 0, 25, rules)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.choice.annealing.length).toBeGreaterThan(DEFAULT_RULES.minAnnealLen)
  })
})

describe('an existing reverse oligo as the outer primer of a part', () => {
  const template = randomDna(100, 12)
  const oligoOver = (from: number, to: number) => revComp(template.slice(from, to)) // pairs with template[from..to), its 3' end at `from`

  it('is used when its footprint reaches the last base of the part, and not when it ends one base short of it', () => {
    expect(fixedAnnealing(template, oligoOver(61, 100), 'reverse')).not.toBeNull()
    expect(fixedAnnealing(template, oligoOver(60, 99), 'reverse')).toBeNull()
  })

  it('the same on a forward oligo: it must begin at or before the first base of the part', () => {
    expect(fixedAnnealing(template, template.slice(0, 39), 'forward')).not.toBeNull()
    expect(fixedAnnealing(template, template.slice(1, 40), 'forward')).toBeNull()
  })

  it('anneals over 12 bases or more: an oligo of exactly 12 is used, one of 11 is not', () => {
    expect(fixedAnnealing(template, template.slice(0, 12), 'forward')?.annealing).toBe(template.slice(0, 12))
    expect(fixedAnnealing(template, template.slice(0, 11), 'forward')).toBeNull()
  })
})
