// A saved Custom cloning window (.seqcloning) is the window it was saved from, in everything downstream of it (29.11.2026). The limits and rules of the planners are settings of the PC (30.11.2026), like its oligo tables:
// opened on a PC whose settings are others than those the plan of the file was made under, the window keeps the plan of its file; only a change of the settings AFTER the window opened asks the planners again, and
// setting them back to what the window opened with is the question of the file again. The real hook is mounted with react-dom on the DOM stand-in (headlessDomForComponentTests.ts).
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { mount } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode } from '../../workspace/headlessDomNodesForComponentTests'
import { overridesOf, withRuleOverrides, type RuleOverrides } from './cloningRuleSettings'
import type { AssemblyPart } from './assemblyParts'
import type { CloningDocument } from './cloningDocument'
import type { PlanOutcome } from './cloningPlanJob'
import { useRestoredPlan } from './useSavedChoices'

const parts: AssemblyPart[] = [
  { id: 'a', name: 'A', sequence: 'ACGT'.repeat(40), source: 'x' },
  { id: 'b', name: 'B', sequence: 'TTGCA'.repeat(40), source: 'x' },
]
/** A plan: the hook holds the plan of a file and never reads inside it (a plan that failed is not held, restoredPlanOf), so a stand-in does. */
const aPlan = { chemistry: 'typeIIS' } as unknown as PlanOutcome
/** The file of a window whose plan was made under the settings `rules` (the options of the plan carry them). */
const fileMadeUnder = (rules: Partial<Record<string, number>> = {}, outcome: PlanOutcome = aPlan): CloningDocument => ({
  parts,
  method: 'typeIIS',
  steps: 'auto',
  enzymes: null,
  overhangs: {},
  junctionEnzymes: {},
  list: { name: '', annotateParts: true, productName: '' },
  oligoNames: {},
  plan: { outcome, options: withRuleOverrides({ chemistry: 'typeIIS' }, overridesOf(rules)), extras: [{}, {}] },
})

function Host({ saved, rules }: { saved: CloningDocument; rules: RuleOverrides }) {
  const restored = useRestoredPlan(saved, { parts, method: 'typeIIS', steps: 'auto', enzymeChoice: null, pins: {}, enzymePins: {}, rules })
  return createElement('span', { 'data-answers': String(restored?.answers) })
}

describe('the plan of a saved window and the settings of the PC it is opened on', () => {
  let mounted: Awaited<ReturnType<typeof mount>> | null = null
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
  })
  const answers = () => everyNode(dom.document.body).find((n) => n.tagName === 'SPAN')?.attributes?.['data-answers']
  const open = async (saved: CloningDocument, rules: RuleOverrides) => {
    mounted = await mount(createElement(Host, { saved, rules }))
  }
  const change = (saved: CloningDocument, rules: RuleOverrides) => mounted!.render(createElement(Host, { saved, rules }))

  it('answers while the settings of this PC are those of the file, and no setting is the case of a file made with none', async () => {
    const file = fileMadeUnder()
    await open(file, overridesOf({}))
    expect(answers()).toBe('true')
  })

  it('keeps the plan of its file on a PC whose settings are others: the settings of this PC are no question of the file', async () => {
    const file = fileMadeUnder()
    await open(file, overridesOf({ minAnnealGc: 8 }))
    expect(answers()).toBe('true')
    const lowered = fileMadeUnder({ clampGc: 1 })
    await mounted!.unmount()
    await open(lowered, overridesOf({ minAnnealGc: 8 }))
    expect(answers()).toBe('true')
  })

  it('asks the planners again when the settings change after the window opened, and the file again when they are set back to what it opened with', async () => {
    const file = fileMadeUnder()
    await open(file, overridesOf({ minAnnealGc: 8 }))
    expect(answers()).toBe('true')
    await change(file, overridesOf({ minAnnealGc: 6 }))
    expect(answers()).toBe('false')
    await change(file, overridesOf({ minAnnealGc: 8 }))
    expect(answers()).toBe('true')
  })

  it('answers where the settings change to those the file was made under, whatever the window opened with', async () => {
    const file = fileMadeUnder({ minAnnealGc: 8 })
    await open(file, overridesOf({}))
    expect(answers()).toBe('true')
    await change(file, overridesOf({ clampGc: 1 }))
    expect(answers()).toBe('false')
    await change(file, overridesOf({ minAnnealGc: 8 }))
    expect(answers()).toBe('true')
  })

  // 04.12.2026: only a PLAN is held. A saved "no plan" was held for the saved inputs, and a window saved by 2.17.13 showed it for parts that 2.17.14 plans, after an input was changed and changed back as well.
  it('holds nothing for a file whose plan FAILED: there is no restored plan, so the window plans anew, whatever the settings of this PC are', async () => {
    const failed = fileMadeUnder({}, { failed: true, reason: 'no plan', details: [] })
    await open(failed, overridesOf({}))
    expect(answers()).toBe('undefined')
    await change(failed, overridesOf({ minAnnealGc: 6 }))
    expect(answers()).toBe('undefined')
  })
})
