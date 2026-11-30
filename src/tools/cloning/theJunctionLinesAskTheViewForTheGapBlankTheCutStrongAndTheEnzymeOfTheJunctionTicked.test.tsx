// Why this test exists (review of the tests, layer D, finding clt2-06): that the junction lines ask the embedded sequence view for the gap blank (blankN), the strong cut line (strongCuts) and the enzyme of the
// junction ticked was pinned by lines of the source of JunctionLines.tsx. The real JunctionLines is mounted here (the embedded sequence view replaced by a stand-in that keeps the props it was handed: the
// real one needs OVE and its stylesheet), and what each line asks of its view is read off those props.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it, vi } from 'vitest'
import JunctionLines from './JunctionLines'
import { CLONING_CHAR_WIDTH } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

interface ViewProps {
  viewName: string
  enzymeNames: string[]
  height?: unknown
  charWidth?: number
  blankN?: boolean
  strongCuts?: boolean
  releaseOnUnmount?: boolean
  copyOverride?: unknown
  renameFeature?: unknown
}
const views = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({
  default: (props: { viewName: string }) => {
    views.set(props.viewName, props)
    return null
  },
}))

const parts = (names: string[]): CloningPart[] => names.map((name, i) => ({ id: name, name, sequence: randomDna(900 - 100 * i, 3 + i, ALL_SITES) }))

/** The views the junction lines of a plan hand to the embedded view, in the order of the junctions. */
async function viewsOf(plan: CloningPlan, input: CloningPart[]): Promise<ViewProps[]> {
  views.clear()
  const m = await mount(<JunctionLines plan={plan} binding={bindingLengths(plan, planTemplates(plan, input))} listNames={new Map()} onRenamePrimer={() => undefined} />)
  await settled(async () => {
    for (let i = 0; i < 10 && views.size < plan.junctions.length; i++) await new Promise((r) => setTimeout(r, 0))
  })
  const out = plan.junctions.map((_, i) => views.get(`cc-junction-${i}`) as ViewProps)
  await m.unmount()
  return out
}

describe('what the junction lines ask of the view', () => {
  it('a Type IIS line: the gap blank, the cut as a strong line, the enzyme of the junction ticked, the letter size of the window, the state of the view released with it', async () => {
    const input = parts(['A', 'B', 'C'])
    const plan = planCloning(input, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const asked = await viewsOf(plan, input)
    expect(asked).toHaveLength(3)
    plan.junctions.forEach((j, i) => {
      expect(j.enzyme, 'set-up: the junction names its enzyme').toBe('SapI')
      expect(asked[i].enzymeNames).toEqual(['SapI'])
      expect(asked[i].blankN).toBe(true)
      expect(asked[i].strongCuts).toBe(true)
      expect(asked[i].releaseOnUnmount).toBe(true)
      expect(asked[i].charWidth).toBe(CLONING_CHAR_WIDTH)
      expect(asked[i].height).toBe('fit')
      expect(typeof asked[i].copyOverride).toBe('function')
      expect(typeof asked[i].renameFeature).toBe('function')
    })
  })

  it('a Gibson line has no enzyme to tick, and asks for the rest as the others do', async () => {
    const input = parts(['A', 'B', 'C'])
    const plan = planCloning(input, { chemistry: 'gibson', gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const asked = await viewsOf(plan, input)
    expect(asked).toHaveLength(3)
    for (const v of asked) {
      expect(v.enzymeNames).toEqual([])
      expect(v.blankN).toBe(true)
      expect(v.strongCuts).toBe(true)
    }
  })
})
