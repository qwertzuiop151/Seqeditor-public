// Project rules at the switch of a Gibson junction: a side is OPEN with what its overlap misses (`weakOn`: no length reaches the melting temperature of the standard overlap, or every stretch occurs more than once),
// and GREY only where no overlap can be on it at all (`cannotBeOn`: the lab's rule for a part made by overlap extension, a part shorter than the shortest overlap), always with the reason in the title of the button.
// (10.12.2026: "The overlap cannot be on this primer" stood there without a reason; then: asked for a Gibson, the program proposes the best one possible and never answers "not possible" where a best effort exists.)
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import OverlapSideSwitch from './OverlapSideSwitch'
import { overlapRefusalText, overlapWeakSideText } from './overlapRefusalText'
import { chooseOverlap, planGibson } from './gibsonPlan'
import { standardMeltingTemperature } from './standardMeltingTemperature'
import { randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'
import { primerTm } from '../../seqview/primerTm'
import { gcCount } from '../../util/dna'

const molecule = (name: string, start: number, length: number) => ({ id: name, name, start, length })
const MAX = Math.min(DEFAULT_RULES.maxOverlapLen, 100)

/** A 200 bp construct of two molecules of 100: the end of the left one is `leftEnd` (as long as the longest overlap the rules allow), the start of the right one is G/C rich and has no copy. */
const construct = (leftEnd: string) => randomDna(100 - leftEnd.length, 21, [], 0.7) + leftEnd + randomDna(100, 22, [], 0.7)
const tmStandard = standardMeltingTemperature(DEFAULT_RULES.minOverlapLen, DEFAULT_RULES.minOverlapGc)

describe('the plan offers every side, and names what a side lacks', () => {
  it('DNA so poor in G/C that no overlap of up to the longest length reaches the melting temperature of the standard overlap: the side is OPEN as the best possible one, and says so', () => {
    const target = construct('AT'.repeat(MAX / 2))
    expect(primerTm('AT'.repeat(MAX / 2))!).toBeLessThan(tmStandard) // set-up: the poorest stretch is below the standard
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), () => 1, DEFAULT_RULES)
    if (typeof res === 'string') throw new Error(res)
    expect(res.canBeOn).toEqual(['left'])
    expect(res.weakOn).toEqual({ right: { kind: 'tm', tm: tmStandard, upTo: MAX } })
    expect(res.cannotBeOn).toBeUndefined()
  })

  it('a stretch that occurs more than once: the side is open as the best possible one, and the reason is the copies', () => {
    const target = construct(randomDna(MAX, 23, [], 0.7))
    const endOfLeft = target.slice(0, 100)
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), (s) => (endOfLeft.endsWith(s) ? 2 : 1), DEFAULT_RULES)
    if (typeof res === 'string') throw new Error(res)
    expect(res.canBeOn).toEqual(['left'])
    expect(res.weakOn).toEqual({ right: { kind: 'unique', upTo: MAX } })
  })

  it('the pass that accepts misses makes the plan with the weak side chosen, the overlap labelled with what it misses', () => {
    const target = construct(randomDna(MAX, 23, [], 0.7))
    const endOfLeft = target.slice(0, 100)
    const pool = (s: string) => (endOfLeft.endsWith(s) ? 2 : 1)
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), pool, { ...DEFAULT_RULES, allowRuleMisses: true }, undefined, undefined, 'right')
    if (typeof res === 'string') throw new Error(res)
    expect(res.carrier).toBe('left') // the overlap on the primer of the RIGHT amplicon is the last bases of the left molecule
    expect(res.notes?.join(' ')).toMatch(/the overlap occurs 2 times in the construct/)
    expect(res.weakOn).toEqual({ right: { kind: 'unique', upTo: MAX } })
    expect(res.canBeOn).toEqual(['left']) // the plain side stays the one the rules allow as they are
  })

  it('the lab rule for a part made by overlap extension keeps the overlap on one side: the other side is GREY, for that rule', () => {
    const target = construct(randomDna(MAX, 24, [], 0.7))
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), () => 1, DEFAULT_RULES, undefined, 'right')
    if (typeof res === 'string') throw new Error(res)
    expect(res.canBeOn).toEqual(['left'])
    expect(res.cannotBeOn).toEqual({ right: { kind: 'rule' } })
  })

  it('a side that is possible as it is has no note at all', () => {
    const target = construct(randomDna(MAX, 25, [], 0.7))
    const both = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), () => 1, DEFAULT_RULES)
    if (typeof both === 'string') throw new Error(both)
    expect(both.canBeOn?.slice().sort()).toEqual(['left', 'right'])
    expect(both.weakOn).toBeUndefined()
    expect(both.cannotBeOn).toBeUndefined()
  })

  it('reaches the junction of a whole plan: each side is plain, weak or refused, never two of them', () => {
    const parts: CloningPart[] = [1, 2, 3].map((k) => ({ id: `P${k}`, name: `P${k}`, sequence: randomDna(600, 30 + k) }))
    const plan = planGibson(parts, { stages: 'single' })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.junctions.length).toBe(3)
    for (const j of plan.junctions) {
      for (const side of ['left', 'right'] as const) {
        const states = [j.canBeOn?.includes(side) ?? false, j.weakOn?.[side] !== undefined, j.cannotBeOn?.[side] !== undefined]
        expect(states.filter(Boolean).length).toBe(1)
      }
    }
  })
})

describe('A/T-rich DNA is met with a longer overlap, not with a refusal', () => {
  /** `len` bases of which every `period`-th is a G or a C (about 100 / period % G/C), the rest A or T in random order (`seed`). */
  const poorInGc = (len: number, period: number, seed: number) => {
    const at = randomDna(len, seed, [], 0)
    return Array.from({ length: len }, (_, i) => (i % period === 0 ? 'GC'[(i / period) % 2] : at[i])).join('')
  }

  it('an end of 14 % G/C (fewer G/C than the rule asks at any length up to the longest) gets an overlap that is longer than the standard one and melts as high as the standard overlap, with no label, and the side is offered', () => {
    const end = poorInGc(MAX, 7, 1)
    expect(gcCount(end)).toBeLessThan(DEFAULT_RULES.minOverlapGc) // set-up: the G/C rule alone cannot be met at any length
    const target = construct(end)
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), () => 1, DEFAULT_RULES, undefined, 'left')
    if (typeof res === 'string') throw new Error(res)
    expect(res.carrier).toBe('left')
    expect(res.length).toBeGreaterThan(DEFAULT_RULES.minOverlapLen)
    expect(res.length).toBeLessThanOrEqual(MAX)
    expect(gcCount(res.sequence)).toBeLessThan(DEFAULT_RULES.minOverlapGc)
    expect(primerTm(res.sequence)!).toBeGreaterThanOrEqual(tmStandard)
    expect(res.notes).toBeUndefined()
    expect(res.canBeOn).toContain('right')
  })

  it('where the G/C rule is met at a length, the choice is the one it always was (the Tm only takes over where no length meets the G/C rule)', () => {
    const target = construct(randomDna(MAX, 41, [], 0.7))
    const res = chooseOverlap(target, molecule('PCR 1', 0, 100), molecule('PCR 2', 100, 100), () => 1, DEFAULT_RULES, undefined, 'left')
    if (typeof res === 'string') throw new Error(res)
    expect(gcCount(res.sequence)).toBeGreaterThanOrEqual(DEFAULT_RULES.minOverlapGc)
  })

  it('the standard melting temperature is the one measured: 20 nt with 10 G/C melt at about 54 C, and it does not change from call to call', () => {
    const t = standardMeltingTemperature(20, 10)
    expect(t).toBeGreaterThan(52)
    expect(t).toBeLessThan(56)
    expect(standardMeltingTemperature(20, 10)).toBe(t)
  })
})

describe('the sentences of the switch', () => {
  const labels = { left: 'PCR 1', right: 'PCR 2' }

  it('an open weak side names the neighbour whose bases the overlap would take, the end of it, and what it misses with the numbers', () => {
    expect(overlapWeakSideText('right', labels, { kind: 'tm', tm: 54.04, upTo: 60 })).toBe(
      'Put the overlap on the primer of PCR 2: the best overlap there is made from the last bases of PCR 1 (up to 60 nt) and melts below 54 °C, the melting temperature of the standard overlap',
    )
    expect(overlapWeakSideText('left', labels, { kind: 'unique', upTo: 60 })).toBe(
      'Put the overlap on the primer of PCR 1: the best overlap there is made from the first bases of PCR 2 and occurs more than once in the construct, so that it can anneal at more than one place',
    )
  })

  it('a grey side says why no overlap can be on it', () => {
    expect(overlapRefusalText('left', labels, { kind: 'rule' })).toBe('The overlap cannot be on the primer of PCR 1: the part made by overlap extension carries it on the other side')
    expect(overlapRefusalText('right', labels, { kind: 'short', upTo: 9 })).toBe('The overlap cannot be on the primer of PCR 2: the last bases of PCR 1 are shorter than the shortest overlap')
  })

  it('stand in the titles of the buttons of the switch: the possible side says what it does, the weak side what it misses (and is not disabled), the refused side why', () => {
    const markup = (junction: Parameters<typeof OverlapSideSwitch>[0]['junction']) =>
      renderToStaticMarkup(createElement(OverlapSideSwitch, { junction, leftLabel: 'PCR 1', rightLabel: 'PCR 2', chosen: undefined, onChoose: () => undefined }))
    const weak = markup({ overlapOn: 'left', canBeOn: ['left'], weakOn: { right: { kind: 'tm', tm: 54, upTo: 60 } } })
    expect(weak).toContain('title="The overlap is on the primer of PCR 1"')
    expect(weak).toContain('title="Put the overlap on the primer of PCR 2: the best overlap there is made from the last bases of PCR 1 (up to 60 nt) and melts below 54 °C, the melting temperature of the standard overlap"')
    expect(weak).not.toContain('disabled')
    const grey = markup({ overlapOn: 'left', canBeOn: ['left'], cannotBeOn: { right: { kind: 'rule' } } })
    expect(grey).toContain('title="The overlap cannot be on the primer of PCR 2: the part made by overlap extension carries it on the other side"')
    expect(grey).toContain('disabled')
  })

  it('never ends in the old wording without a reason', () => {
    for (const refusal of [{ kind: 'rule' }, { kind: 'short', upTo: 9 }, { kind: 'tm', tm: 54, upTo: 60 }, { kind: 'unique', upTo: 40 }, undefined] as const) {
      for (const side of ['left', 'right'] as const) expect(overlapRefusalText(side, labels, refusal)).not.toMatch(/ here$/)
    }
  })
})
