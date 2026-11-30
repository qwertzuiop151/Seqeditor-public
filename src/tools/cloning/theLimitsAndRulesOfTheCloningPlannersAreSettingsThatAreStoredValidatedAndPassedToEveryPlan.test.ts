// The limits and rules the Custom cloning planners work with are settings of the person (30.11.2026, after the failure message of a part for which no annealing part passes the G/C rules: "then it has to be done
// with fewer G/C"). What has to hold: every number of CloningRules that a person can sensibly set is settable, in a range that holds its default; only what differs from the default is stored; a damaged or
// out-of-range stored value is ignored and never becomes a setting; the settings go into the options of a plan and change the plan (an AT-rich list that needed the second pass, with its misses named, is
// planned without them once the minimum is lowered); and the question a saved window answers tells settings apart, so that a saved plan does not answer a window whose settings are others.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { askedKey, savedAskedKey, type CloningDocument } from './cloningDocument'
import {
  CLONING_RULES_KEY,
  NO_RULE_OVERRIDES,
  RULE_FIELDS,
  effectiveRules,
  getRuleOverrides,
  overridesKey,
  overridesOf,
  overridesOfOptions,
  resetRuleOverrides,
  ruleConflicts,
  setRuleOverride,
  withRuleOverrides,
} from './cloningRuleSettings'
import { part } from './cloningTestSequences'
import { planCloning, type PlanOptions } from './planCloning'
import { DEFAULT_RULES, isFailure } from './cloningTypes'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', memoryStorage(store))
})
afterEach(() => vi.unstubAllGlobals())

describe('which rules are settable', () => {
  it('is every number of CloningRules but the two that are no limit of a design, each with a range that holds its default', () => {
    const numbers = Object.keys(DEFAULT_RULES).filter((k) => typeof DEFAULT_RULES[k as keyof typeof DEFAULT_RULES] === 'number' && k !== 'nearCopyMismatch')
    expect(RULE_FIELDS.map((f) => f.key).sort()).toEqual(numbers.sort())
    for (const f of RULE_FIELDS) {
      const d = DEFAULT_RULES[f.key]
      expect(Number.isInteger(d), f.key).toBe(true)
      expect(d >= f.min && d <= f.max, `${f.key}: ${d} within ${f.min} to ${f.max}`).toBe(true)
      expect(f.label.length, f.key).toBeGreaterThan(0)
      expect(f.hint.length, f.key).toBeGreaterThan(0)
    }
  })

  it('has no dash as a long stroke in any text a person reads', () => {
    for (const f of RULE_FIELDS) expect(`${f.label} ${f.hint} ${f.group}`).not.toMatch(/[–—]/)
  })
})

describe('the stored settings', () => {
  it('are none where nothing is stored, and the same object every time they are asked for', () => {
    expect(getRuleOverrides()).toBe(NO_RULE_OVERRIDES)
    expect(getRuleOverrides()).toBe(getRuleOverrides())
  })

  it('keep only what differs from the default: a value set back to its default is no setting, and the stored text goes with the last one', () => {
    setRuleOverride('minAnnealGc', 8)
    expect(getRuleOverrides()).toEqual({ minAnnealGc: 8 })
    expect(JSON.parse(store.get(CLONING_RULES_KEY)!)).toEqual({ minAnnealGc: 8 })
    setRuleOverride('clampGc', 2)
    expect(getRuleOverrides()).toEqual({ minAnnealGc: 8, clampGc: 2 })
    setRuleOverride('minAnnealGc', DEFAULT_RULES.minAnnealGc)
    expect(getRuleOverrides()).toEqual({ clampGc: 2 })
    setRuleOverride('clampGc', DEFAULT_RULES.clampGc)
    expect(getRuleOverrides()).toBe(NO_RULE_OVERRIDES)
    expect(store.get(CLONING_RULES_KEY) ?? '').toBe('')
  })

  it('are a new object when one changes, so that a view that follows them draws again', () => {
    const before = getRuleOverrides()
    setRuleOverride('maxPrimerLen', 100)
    expect(getRuleOverrides()).not.toBe(before)
  })

  it('bring a value into the range of its rule and make it a whole number', () => {
    setRuleOverride('clampGc', 9)
    expect(getRuleOverrides().clampGc).toBe(5)
    setRuleOverride('maxPrimerLen', 5)
    expect(getRuleOverrides().maxPrimerLen).toBe(40)
    setRuleOverride('tileOverlap', 24.6)
    expect(getRuleOverrides().tileOverlap).toBe(25)
  })

  it('go back to the defaults at once with the reset', () => {
    setRuleOverride('minAnnealGc', 8)
    setRuleOverride('maxTiles', 4)
    resetRuleOverrides()
    expect(getRuleOverrides()).toBe(NO_RULE_OVERRIDES)
    expect(store.get(CLONING_RULES_KEY) ?? '').toBe('')
  })

  it('ignore a damaged or out-of-range stored value, and never turn it into a setting', () => {
    store.set(CLONING_RULES_KEY, '{"minAnnealGc":-3,"clampGc":2.5,"foo":4,"maxTiles":"x","tileOverlap":25,"maxPrimerLen":120}')
    expect(getRuleOverrides()).toEqual({ tileOverlap: 25 })
    store.set(CLONING_RULES_KEY, '{ not json')
    expect(getRuleOverrides()).toBe(NO_RULE_OVERRIDES)
    store.set(CLONING_RULES_KEY, '[1,2]')
    expect(getRuleOverrides()).toBe(NO_RULE_OVERRIDES)
    expect(overridesOf(null)).toBe(NO_RULE_OVERRIDES)
    expect(overridesOf({ minAnnealGc: 10 })).toBe(NO_RULE_OVERRIDES)
  })
})

describe('the settings in the options of a plan', () => {
  const options: PlanOptions = { chemistry: 'typeIIS', typeIIS: { stages: 'single', rules: { maxTiles: 4 } }, gibson: { stages: 'auto' }, hybrid: { enzymes: ['BsaI'] } }

  it('leave the very same options where there are none, so that a plan asked with the defaults is asked what it always was', () => {
    expect(withRuleOverrides(options, NO_RULE_OVERRIDES)).toBe(options)
  })

  it('are the rules of the three methods, over the own rules of the options, and nothing else of the options changes', () => {
    const out = withRuleOverrides(options, overridesOf({ minAnnealGc: 8, maxTiles: 2 }))
    expect(out.typeIIS).toEqual({ stages: 'single', rules: { maxTiles: 2, minAnnealGc: 8 } })
    expect(out.gibson).toEqual({ stages: 'auto', rules: { minAnnealGc: 8, maxTiles: 2 } })
    expect(out.hybrid).toEqual({ enzymes: ['BsaI'], rules: { minAnnealGc: 8, maxTiles: 2 } })
    expect(out.chemistry).toBe('typeIIS')
    expect(overridesOfOptions(out)).toEqual({ minAnnealGc: 8, maxTiles: 2 })
    expect(overridesOfOptions(undefined)).toBe(NO_RULE_OVERRIDES)
  })

  it('tell two sets apart as text, and say nothing where there are none', () => {
    expect(overridesKey(NO_RULE_OVERRIDES)).toBe('')
    expect(overridesKey(overridesOf({ clampGc: 2, minAnnealGc: 8 }))).toBe(overridesKey(overridesOf({ minAnnealGc: 8, clampGc: 2 })))
    expect(overridesKey(overridesOf({ clampGc: 2 }))).not.toBe(overridesKey(overridesOf({ clampGc: 1 })))
  })

  it('change the plan: an AT-rich list is planned with its misses named, and without them once the minimum G/C is lowered', () => {
    // an AT-rich stretch on both sides of every junction: no overlap of 20 nt can carry 10 G/C (softRules.test.ts)
    const parts = [part('a', 500, 31, 0.04), part('b', 500, 32, 0.04), part('v', 1500, 33)]
    const asked = (overrides = NO_RULE_OVERRIDES) => planCloning(parts, withRuleOverrides({ chemistry: 'gibson' }, overrides))
    const dflt = asked()
    if (isFailure(dflt)) throw new Error(dflt.reason)
    expect(dflt.warnings.join(' ')).toMatch(/the overlap carries \d+ G\/C \(minimum 10\)/)
    const lowered = asked(overridesOf({ minOverlapGc: 0, minAnnealGc: 0, clampGc: 0 }))
    if (isFailure(lowered)) throw new Error(lowered.reason)
    expect(lowered.verification.circleEqualsTarget).toBe(true)
    expect(lowered.warnings.join(' ')).not.toMatch(/G\/C \(minimum/)
  })
})

describe('settings that contradict each other', () => {
  it('are none for the defaults and are named in words for a shortest overlap above the longest, a preferred oligo above the longest, a part on two primers above twice the part on one', () => {
    expect(ruleConflicts(DEFAULT_RULES)).toEqual([])
    expect(ruleConflicts(effectiveRules(overridesOf({ minOverlapLen: 50, maxOverlapLen: 30 })))).toEqual(['The shortest overlap is longer than the longest overlap tried.'])
    expect(ruleConflicts(effectiveRules(overridesOf({ preferredOligoLen: 150, maxPrimerLen: 100 })))).toEqual(['The preferred oligo length exceeds the longest oligo.'])
    expect(ruleConflicts(effectiveRules(overridesOf({ maxSplitPart: 300 })))).toEqual(['A part carried on two primers is at most twice the part carried on one.'])
  })
})

describe('the question a saved window answers', () => {
  const parts = [{ id: 'a', name: 'A', sequence: 'ACGT'.repeat(40), source: 'x' }, { id: 'b', name: 'B', sequence: 'TTGCA'.repeat(40), source: 'x' }]
  const none = {}

  it('is the key it always was where there are no settings, and another key for each other set', () => {
    const plain = askedKey(parts, 'typeIIS', 'auto', null, none, none)
    expect(askedKey(parts, 'typeIIS', 'auto', null, none, none, NO_RULE_OVERRIDES)).toBe(plain)
    const lowered = askedKey(parts, 'typeIIS', 'auto', null, none, none, overridesOf({ minAnnealGc: 8 }))
    expect(lowered).not.toBe(plain)
    expect(askedKey(parts, 'typeIIS', 'auto', null, none, none, overridesOf({ minAnnealGc: 7 }))).not.toBe(lowered)
  })

  it('is read from the options a saved plan was made with: a window answers it only while its settings are those', () => {
    const saved = (rules?: Partial<typeof DEFAULT_RULES>): Pick<CloningDocument, 'parts' | 'method' | 'steps' | 'enzymes' | 'overhangs' | 'junctionEnzymes' | 'plan'> => ({
      parts,
      method: 'typeIIS',
      steps: 'auto',
      enzymes: null,
      overhangs: {},
      junctionEnzymes: {},
      plan: { outcome: { failed: true, reason: 'x', details: [] }, options: withRuleOverrides({ chemistry: 'typeIIS' }, overridesOf(rules)), extras: [] },
    })
    expect(savedAskedKey(saved())).toBe(askedKey(parts, 'typeIIS', 'auto', null, none, none))
    expect(savedAskedKey(saved({ minAnnealGc: 8 }))).toBe(askedKey(parts, 'typeIIS', 'auto', null, none, none, overridesOf({ minAnnealGc: 8 })))
    expect(savedAskedKey(saved({ minAnnealGc: 8 }))).not.toBe(askedKey(parts, 'typeIIS', 'auto', null, none, none))
    expect(savedAskedKey({ ...saved(), plan: null })).toBe(askedKey(parts, 'typeIIS', 'auto', null, none, none))
  })
})
