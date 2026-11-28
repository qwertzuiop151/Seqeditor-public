// What the planners work out is kept for as long as its inputs are the same, so that a search over the groupings of ten parts chooses an annealing part ONCE and not once per
// grouping (whole-app review stage 2, cc2-04 and [7]: ten AT-rich parts took 13 s, a certain failure with ten parts 3 s). What is counted is the number of annealing parts chosen
// and of asks answered from memory, never time. The answers are the ones the choice itself gives (chooseAnnealing, untouched by this), and the answer of a search is the
// answer of the groupings one by one.
import { beforeEach, describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { ALL_SITES, SITES, plant, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningRules } from './cloningTypes'
import { annealingWork, chooseAnnealing, forgetAnnealingAnswers, forwardAnnealing, plainTpl, reverseAnnealing, tplSlice, type Tpl } from './primerDesign'
import { planCloning } from './planCloning'
import { groupings } from './groupings'
import { designChainTube, planTypeIIS } from './typeIISPlan'
import { analyseEnzymes } from './enzymeRanking'
import { prepareParts } from './prepareParts'
import type { CandidateSet } from './typeIISWindows'

beforeEach(forgetAnnealingAnswers)

/** The choice itself, as forwardAnnealing / reverseAnnealing read the template (restated here, not taken from them). */
const directForward = (t: Tpl, from: number, tail: number, rules: CloningRules) => {
  const lo = t.lo ?? 0
  const hi = t.hi ?? t.length
  return chooseAnnealing(t, (n) => (from >= lo && from + n <= hi ? tplSlice(t, from, n) : null), tail, rules)
}
const directReverse = (t: Tpl, to: number, tail: number, rules: CloningRules) => {
  const lo = t.lo ?? 0
  const hi = t.hi ?? t.length
  return chooseAnnealing(
    t,
    (n) => {
      if (to > hi || to - n < lo) return null
      const s = tplSlice(t, to - n, n)
      return s === null ? null : revComp(s)
    },
    tail,
    rules,
  )
}

describe('an annealing part that is asked for again', () => {
  const tpl = plainTpl(randomDna(400, 3, [], 0.45))

  it('is chosen once: the second ask is answered from memory, with the very answer of the first', () => {
    const before = annealingWork()
    const first = forwardAnnealing(tpl, 10, 11, DEFAULT_RULES)
    const second = forwardAnnealing(tpl, 10, 11, DEFAULT_RULES)
    const after = annealingWork()
    expect([after.made - before.made, after.served - before.served]).toEqual([1, 1])
    expect(second).toBe(first)
  })

  it('is the answer the choice itself gives, for forward and reverse parts of many templates, places, tails and rules', () => {
    let seed = 50
    for (let i = 0; i < 160; i++) {
      const circular = i % 3 === 0
      const bases = randomDna(150 + ((i * 37) % 500), seed++, [], [0.25, 0.4, 0.55][i % 3])
      const t: Tpl = { seq: bases, circular, offset: (i * 11) % 40, length: Math.min(bases.length - 40, 140 + ((i * 13) % 200)) }
      const place = 5 + ((i * 29) % 100)
      const tail = [0, 11, 25, 45][i % 4]
      const rules: CloningRules = { ...DEFAULT_RULES, ...(i % 5 === 0 ? { allowRuleMisses: true } : {}), ...(i % 7 === 0 ? { minAnnealGc: 8 } : {}) }
      const f = forwardAnnealing(t, place, tail, rules)
      const r = reverseAnnealing(t, place + 60, tail, rules)
      expect(f, `forward ${i}`).toEqual(directForward(t, place, tail, rules))
      expect(r, `reverse ${i}`).toEqual(directReverse(t, place + 60, tail, rules))
      // and again, from memory
      expect(forwardAnnealing(t, place, tail, rules)).toBe(f)
    }
  })

  it('is a different question when anything it depends on is different: the tail, the place, the rules (read at the ask, also from one object), the template', () => {
    const rules: CloningRules = { ...DEFAULT_RULES }
    const a = forwardAnnealing(tpl, 10, 11, rules)
    expect(forwardAnnealing(tpl, 10, 30, rules)).toEqual(directForward(tpl, 10, 30, rules))
    expect(forwardAnnealing(tpl, 11, 11, rules)).toEqual(directForward(tpl, 11, 11, rules))
    // one rules object, changed between two asks
    rules.minAnnealGc = 40
    const strict = forwardAnnealing(tpl, 10, 11, rules)
    expect(strict).toEqual(directForward(tpl, 10, 11, rules))
    expect(strict).not.toEqual(a)
    rules.minAnnealGc = DEFAULT_RULES.minAnnealGc
    expect(forwardAnnealing(tpl, 10, 11, rules)).toEqual(a)
    // the same bases as a circle, with an offset, as a shorter part, with carried limits
    expect(forwardAnnealing({ ...tpl, circular: true }, 10, 11, rules)).toEqual(directForward({ ...tpl, circular: true }, 10, 11, rules))
    expect(forwardAnnealing({ ...tpl, offset: 3 }, 10, 11, rules)).toEqual(directForward({ ...tpl, offset: 3 }, 10, 11, rules))
    for (const other of [{ ...tpl, length: 24 }, { ...tpl, lo: 8, hi: 30 }, { ...tpl, lo: 12 }, { ...tpl, hi: 31 }]) {
      expect(forwardAnnealing(other, 10, 11, rules), `limits ${other.length}/${other.lo}/${other.hi}`).toEqual(directForward(other, 10, 11, rules))
    }
  })

  it('is a different question with a longer tail: the reason a part is refused names how much room the tail leaves', () => {
    const poor = plainTpl(randomDna(300, 5, [], 0.02)) // next to no G/C: no annealing part passes
    const short = forwardAnnealing(poor, 10, 11, DEFAULT_RULES)
    const long = forwardAnnealing(poor, 10, 60, DEFAULT_RULES)
    expect(short.ok).toBe(false)
    expect(short).toEqual(directForward(poor, 10, 11, DEFAULT_RULES))
    expect(long).toEqual(directForward(poor, 10, 60, DEFAULT_RULES))
    expect(long).not.toEqual(short) // the case does what it is for
  })

  it('is a different question for the reverse part than for the forward part at the same place', () => {
    const forward = forwardAnnealing(tpl, 60, 11, DEFAULT_RULES)
    const reverse = reverseAnnealing(tpl, 60, 11, DEFAULT_RULES)
    expect(forward).toEqual(directForward(tpl, 60, 11, DEFAULT_RULES))
    expect(reverse).toEqual(directReverse(tpl, 60, 11, DEFAULT_RULES))
    expect(reverse).not.toEqual(forward) // the case does what it is for
  })

  it('is a different question for a circle than for the same bases read as a line: a copy across the origin makes the short parts not unique', () => {
    const unit = 'ACGTTGCAAGTC'
    const line = plainTpl(unit + unit + randomDna(300, 77, [], 0.45) + unit)
    const circle: Tpl = { ...line, circular: true }
    const asLine = forwardAnnealing(line, 0, 0, DEFAULT_RULES)
    const asCircle = forwardAnnealing(circle, 0, 0, DEFAULT_RULES)
    expect(asLine).toEqual(directForward(line, 0, 0, DEFAULT_RULES))
    expect(asCircle).toEqual(directForward(circle, 0, 0, DEFAULT_RULES))
    expect(asCircle).not.toEqual(asLine) // the case does what it is for
  })

  it('cannot be changed by whoever gets it: it is the same answer for everyone', () => {
    const answer = forwardAnnealing(tpl, 10, 11, DEFAULT_RULES)
    expect(Object.isFrozen(answer)).toBe(true)
    if (answer.ok) {
      expect(Object.isFrozen(answer.choice)).toBe(true)
      expect(() => ((answer.choice as { annealing: string }).annealing = 'ACGT')).toThrow()
    }
  })
})

describe('planning the same parts again', () => {
  const parts = Array.from({ length: 5 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(500 + 30 * i, 600 + i, ALL_SITES) }))

  it('chooses no annealing part the second time (a rename, a click: nothing the planners read has changed)', () => {
    const first = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto' } })
    const before = annealingWork()
    const second = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto' } })
    const after = annealingWork()
    expect(isFailure(first)).toBe(false)
    expect(after.made - before.made).toBe(0)
    expect(after.served - before.served).toBeGreaterThan(0)
    expect(second).toEqual(first)
  })
})

describe('a search over the groupings of ten AT-rich parts', () => {
  // plant organelle DNA: 25 % G/C, so that no grouping passes the lab rules and every one of the 1013 is designed before the search gives up
  const parts = Array.from({ length: 10 }, (_, i) => ({ id: 'P' + i, name: 'P' + i, sequence: randomDna(300, 300 + i, [], 0.25) }))

  // Measured 24.11.2026 for exactly this call: before the fix every ask was a choice, 239,492 of them (5.7 s); now the search asks 33,639 times (the junction windows of two
  // parts side by side are worked out once for the whole search, not once per grouping) and chooses 1,313 annealing parts (every other ask is answered from memory), 0.23 s.
  it('works out the junction windows once for the whole search and chooses each annealing part once', () => {
    const before = annealingWork()
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto' } })
    const after = annealingWork()
    const made = after.made - before.made
    const served = after.served - before.served
    expect(groupings(10)).toHaveLength(1013)
    expect(isFailure(plan)).toBe(false) // the soft pass, once the strict search has given up
    expect(made).toBeGreaterThan(0)
    expect(served).toBeGreaterThan(10 * made) // memory: most asks are answered from what was chosen before
    expect(made + served).toBeLessThan(100_000) // windows kept for the whole search: the asks themselves are a seventh of what a search without them needed
  })
})

describe('the answer of a search over groupings', () => {
  it('is the answer of the groupings taken one by one: every arc of every grouping gets the tube it gets worked out alone, however much the search kept from the arcs before it', () => {
    const parts = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(450 + 25 * i, 900 + i, ALL_SITES) }))
    const names = ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI']
    expect(isFailure(planTypeIIS(parts, { stages: 'two-step', enzymes: names, candidates: false }))).toBe(false)
    const prepared = prepareParts(parts)
    if ('failed' in prepared) throw new Error(prepared.reason)
    const analyses = analyseEnzymes(names, prepared)
    const outer = { left: '', right: '' }
    const arcsOfEveryGrouping = groupings(parts.length).flatMap((arcs) => arcs.map((arc, ai) => ({ arc, no: ai + 1 }))).filter(({ arc }) => arc.length > 1)
    const tubeOf = (arc: number[], no: number, kept?: Map<string, CandidateSet>) => designChainTube(prepared, arc, no, analyses, DEFAULT_RULES, `Tube ${no}`, outer, [], undefined, kept)
    // each arc worked out alone: nothing kept, the annealing parts chosen afresh
    const alone = arcsOfEveryGrouping.map(({ arc, no }) => {
      forgetAnnealingAnswers()
      return tubeOf(arc, no)
    })
    // the same arcs in the order of the search, with the one set of junction windows (and the annealing parts) that the search keeps for all its groupings
    forgetAnnealingAnswers()
    const kept = new Map<string, CandidateSet>()
    const together = arcsOfEveryGrouping.map(({ arc, no }) => tubeOf(arc, no, kept))
    // (6 parts have 57 groupings with 90 arcs of two parts or more; a tube was designed for each of them, so that equal tubes are tubes and not twice nothing)
    expect(arcsOfEveryGrouping.length).toBeGreaterThan(80)
    expect(alone.filter((t) => t !== null).length).toBeGreaterThan(80)
    expect(together).toEqual(alone)
    // (the arcs were designed through the shared windows: they are in it)
    expect(kept.size).toBeGreaterThan(0)
  })
})

describe('a circle that no enzyme can close', () => {
  // one site of each of the five enzymes in the construct: every candidate cuts it, and the last reaction of every grouping needs one that does not
  const parts = Array.from({ length: 10 }, (_, i) => {
    let sequence = randomDna(600, 10 + i, ALL_SITES)
    if (i < 5) sequence = plant(sequence, Object.values(SITES)[i], 300)
    return { id: 'p' + i, name: 'P' + i, sequence }
  })

  it('is refused at once, without one grouping designed, and the reason is the one that is true of every grouping', () => {
    const before = annealingWork()
    const plan = planTypeIIS(parts, { stages: 'auto', enzymes: ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI'], candidates: false })
    const after = annealingWork()
    expect(isFailure(plan)).toBe(true)
    if (isFailure(plan)) expect(plan.details).toContain('no enzyme without a site in the construct can close the circle')
    expect(after.made - before.made).toBe(0)
  })
})
