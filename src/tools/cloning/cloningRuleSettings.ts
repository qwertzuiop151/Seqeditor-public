// The limits and rules the Custom cloning planners work with, as settings of the user (30.11.2026): the target values for the primers (length and G/C of the annealing part, the clamp, the stretch tolerated at
// another site), the limits of an oligo, of a Gibson overlap, of a Type IIS overhang and of the short parts. ONE definition of which rules can be set, in which range and under which words, and of how
// they are stored, read and followed. The planners take them as `rules` of their options (cloningTypes.ts CloningRules); the window reads them through `useRuleOverrides` and shows them in its settings panel
// (CloningSettings.tsx). Only what differs from the default is stored: a value that equals its default is no setting, so a list planned with the defaults is asked exactly what it was asked before.
import { useSyncExternalStore } from 'react'
import { storedKey } from '../../util/storedKey'
import { DEFAULT_RULES, type CloningRules } from './cloningTypes'
import type { PlanOptions } from './planCloning'

export const CLONING_RULES_KEY = 'seqeditor.cloning.rules.v1'
const stored = storedKey(CLONING_RULES_KEY)

/** The rules a person can set: the numbers of CloningRules. (allowRuleMisses and allowSharedEnds are the logic of the planning passes, nearCopyMismatch only the threshold of a report.) */
export type SettableRule = Exclude<keyof CloningRules, 'allowRuleMisses' | 'allowSharedEnds' | 'nearCopyMismatch'>
export type RuleOverrides = Readonly<Partial<Record<SettableRule, number>>>

export const RULE_GROUPS = ['Annealing part', 'Oligos', 'Gibson overlaps', 'Type IIS overhangs', 'Short parts'] as const
export type RuleGroup = (typeof RULE_GROUPS)[number]

export interface RuleField {
  key: SettableRule
  group: RuleGroup
  label: string
  /** Shown after the value: nt, bp or nothing (a count). */
  unit: string
  min: number
  max: number
  /** One sentence for the tooltip: what the number does. */
  hint: string
}

const field = (key: SettableRule, group: RuleGroup, label: string, unit: string, min: number, max: number, hint: string): RuleField => ({ key, group, label, unit, min, max, hint })

/** The settable rules in the order of the panel: the primers first (what a failed design is usually changed by), the short parts last. */
export const RULE_FIELDS: readonly RuleField[] = [
  field('minAnnealLen', 'Annealing part', 'Shortest annealing part', 'nt', 12, 40, 'Shortest stretch of a primer that pairs with the template.'),
  field('minAnnealGc', 'Annealing part', 'Minimum G/C in the annealing part', '', 0, 30, 'Fewer G/C are used only where no annealing part reaches this number; the plan then names the miss.'),
  field('clampGc', 'Annealing part', 'Minimum G/C in the last five nt', '', 0, 5, 'G/C among the five 3\u2032 terminal bases of the annealing part (3\u2032 clamp). A miss is named in the plan.'),
  field('maxOffTargetRun', 'Annealing part', 'Longest 3\u2032 match at another site', 'nt', 6, 30, 'Longest 3\u2032-anchored match of an annealing part tolerated at any other site of the template.'),
  field('relaxedOffTargetRun', 'Annealing part', 'Longest shared 3\u2032 stretch accepted', 'nt', 0, 30, 'Where no annealing part has a unique 3\u2032 end, an annealing part that shares at most this many 3\u2032 bases with another site is used and labelled. 0 switches this off.'),
  field('maxPrimerLen', 'Oligos', 'Longest oligo', 'nt', 40, 300, 'Upper limit for every oligo of a plan: annealing part, tail and recognition site together.'),
  field('preferredOligoLen', 'Oligos', 'Preferred oligo length', 'nt', 30, 300, 'The oligos of an overlap-extension part stay within this length where a tiling allows it.'),
  field('minOverlapLen', 'Gibson overlaps', 'Shortest overlap', 'nt', 15, 60, 'Shortest overlap between two neighbouring fragments.'),
  field('maxOverlapLen', 'Gibson overlaps', 'Longest overlap tried', 'nt', 20, 120, 'Longest overlap between two neighbouring fragments that is looked for.'),
  field('minOverlapGc', 'Gibson overlaps', 'Minimum G/C in an overlap', '', 0, 40, 'Fewer G/C are used only where no overlap reaches this number; the plan then names the miss.'),
  field('overhangReach', 'Type IIS overhangs', 'Overhang window at a junction', 'nt', 0, 30, 'How far from a junction the overhang of a Type IIS site may sit.'),
  field('overhangDistance', 'Type IIS overhangs', 'Minimum differences between overhangs', '', 1, 4, 'The overhangs of one reaction differ at this many positions, from each other and from the reverse complement of each other.'),
  field('maxCarried', 'Short parts', 'Longest part carried on one primer', 'bp', 0, 200, 'A part up to this length is carried in the 5\u2032 tail of the primer of a neighbour.'),
  field('maxSplitPart', 'Short parts', 'Longest part carried on two primers', 'bp', 0, 400, 'A part up to this length is carried half on each neighbour.'),
  field('maxOverlapExtensionPart', 'Short parts', 'Longest part made by overlap extension', 'bp', 60, 2000, 'Longest part that can be made from oligos by overlap extension.'),
  field('maxTiles', 'Short parts', 'Most tiles in overlap extension', '', 2, 20, 'Most oligos between the two outer primers of a part made by overlap extension.'),
  field('tileOverlap', 'Short parts', 'Overlap of neighbouring oligos', 'nt', 15, 40, 'Length of the unique stretch that two neighbouring oligos of an overlap-extension part share.'),
  field('maxDuplexCore', 'Short parts', 'Longest annealed duplex', 'bp', 20, 250, 'Longest double-stranded core of a part made from two annealed oligos.'),
]

export const RULE_FIELD_BY_KEY: Readonly<Record<SettableRule, RuleField>> = Object.fromEntries(RULE_FIELDS.map((f) => [f.key, f])) as Record<SettableRule, RuleField>

/** No setting differs from the default: one object for every such state, so that a view that holds it sees no change. */
export const NO_RULE_OVERRIDES: RuleOverrides = Object.freeze({})

/** The value a person typed or a file held as a setting: a whole number within the range of its rule, or null. */
function validValue(key: SettableRule, v: unknown): number | null {
  const f = RULE_FIELD_BY_KEY[key]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < f.min || v > f.max) return null
  return v
}

/** The settings of a stored text or of the rules of saved options: every settable rule that holds a valid value that is not its default; anything else (damaged, out of range, unknown) is ignored, never turned into a setting. */
export function overridesOf(raw: unknown): RuleOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_RULE_OVERRIDES
  const out: Partial<Record<SettableRule, number>> = {}
  for (const f of RULE_FIELDS) {
    const v = validValue(f.key, (raw as Record<string, unknown>)[f.key])
    if (v !== null && v !== DEFAULT_RULES[f.key]) out[f.key] = v
  }
  return Object.keys(out).length ? Object.freeze(out) : NO_RULE_OVERRIDES
}

let cache: { raw: string; value: RuleOverrides } | null = null

/** The settings now. The same object for as long as the stored text is the same (a view that subscribes sees a change exactly when there is one). */
export function getRuleOverrides(): RuleOverrides {
  const raw = stored.read()
  if (cache && cache.raw === raw) return cache.value
  let value = NO_RULE_OVERRIDES
  if (raw) {
    try {
      value = overridesOf(JSON.parse(raw))
    } catch {
      value = NO_RULE_OVERRIDES
    }
  }
  cache = { raw, value }
  return value
}

/** Set one rule. A value outside its range is brought into it; a value that equals the default takes the setting away. */
export function setRuleOverride(key: SettableRule, value: number): void {
  const f = RULE_FIELD_BY_KEY[key]
  const n = Math.min(f.max, Math.max(f.min, Math.round(value)))
  const next: Partial<Record<SettableRule, number>> = { ...getRuleOverrides() }
  if (n === DEFAULT_RULES[key]) delete next[key]
  else next[key] = n
  stored.write(Object.keys(next).length ? JSON.stringify(next) : '')
}

/** Every rule back to its default. */
export function resetRuleOverrides(): void {
  stored.write('')
}

/** Tell onChange whenever the settings change, in this page or (the app may run in more than one window) in another; returns the way to stop. */
export const subscribeRuleOverrides = stored.subscribe

/** The settings, followed: a window that reads them draws and plans again when one changes. */
export const useRuleOverrides = (): RuleOverrides => useSyncExternalStore(subscribeRuleOverrides, getRuleOverrides)

/** The rules the planners work with under these settings. */
export const effectiveRules = (overrides: RuleOverrides): CloningRules => ({ ...DEFAULT_RULES, ...overrides })

/**
 * The options of a plan with the settings in them: the rules of the three methods are the settings over the own rules of the options. No setting: the very same options, so that a plan asked with the
 * defaults is asked exactly what it was asked before the settings existed.
 */
export function withRuleOverrides(options: PlanOptions, overrides: RuleOverrides): PlanOptions {
  if (!Object.keys(overrides).length) return options
  return {
    ...options,
    typeIIS: { ...options.typeIIS, rules: { ...options.typeIIS?.rules, ...overrides } },
    gibson: { ...options.gibson, rules: { ...options.gibson?.rules, ...overrides } },
    hybrid: { ...options.hybrid, rules: { ...options.hybrid?.rules, ...overrides } },
  }
}

/** The settings a plan was made under, read from its options (the three methods carry the same ones). */
export const overridesOfOptions = (options: PlanOptions | undefined): RuleOverrides => overridesOf(options?.typeIIS?.rules)

/** The settings as the text that tells two sets apart; empty where there are none. */
export function overridesKey(overrides: RuleOverrides): string {
  const set = RULE_FIELDS.filter((f) => overrides[f.key] !== undefined).map((f) => [f.key, overrides[f.key]])
  return set.length ? JSON.stringify(set) : ''
}

/** Settings that contradict each other, in words; the plan is asked with them all the same and says what it cannot do. */
export function ruleConflicts(rules: CloningRules): string[] {
  const out: string[] = []
  if (rules.minOverlapLen > rules.maxOverlapLen) out.push('The shortest overlap is longer than the longest overlap tried.')
  if (rules.preferredOligoLen > rules.maxPrimerLen) out.push('The preferred oligo length exceeds the longest oligo.')
  if (rules.maxSplitPart > 2 * rules.maxCarried) out.push('A part carried on two primers is at most twice the part carried on one.')
  return out
}
