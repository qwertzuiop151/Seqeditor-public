// A Gibson plan that takes oligos of the lab's tables as the plain primers of a part's ends (the case of 29.11.2026, see theWindowHandsTheOligosOfTheTablesToTheGibsonPlannerAtTheEndsOfEveryPart.test.ts)
// is drawn by the real JunctionLines (the embedded sequence view replaced by a stand-in that keeps what it was handed): the bars of the junction lines carry the names the oligos have in the table, the whole
// oligo is copied from its bar, and an existing oligo is not renamable from its bar (its name is the lab's).
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it, vi } from 'vitest'
import JunctionLines from './JunctionLines'
import { bindingLengths, planInputOf } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'
import { randomDna } from './cloningTestSequences'
import { revComp } from '../../util/dna'

interface Bar {
  id: string
  name: string
  type: string
  start: number
  end: number
}
interface ViewProps {
  viewName: string
  sequenceData: { features: Record<string, Bar> }
  copyOverride?: (sel: { start: number; end: number }) => string | null
  renameFeature?: (bar: Bar) => unknown
}
const views = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({
  default: (props: { viewName: string }) => {
    views.set(props.viewName, props)
    return null
  },
}))

const source = randomDna(3000, 81, [], 0.55)
const at = (name: string, from: number, to: number): AssemblyPart => ({ id: name, name, sequence: source.slice(from, to), source: `construct: ${from + 1}-${to}`, template: { sequence: source, circular: true, start: from } })
const parts = [at('feature', 700, 1400), at('stretch', 600, 2000)]
const oStart = source.slice(600, 636)
const oEnd = revComp(source.slice(1980, 2000))
const oligos = [
  { name: 'oStart', sequence: oStart },
  { name: 'oEnd', sequence: oEnd },
]

describe('the junction lines of a Gibson plan with oligos of the lab', () => {
  it('draw them as primer bars under their table names, copy them whole, and do not rename them', async () => {
    const input = planInputOf(parts, oligos)
    const plan = planCloning(input, { chemistry: 'gibson', gibson: { stages: 'auto' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.primers.filter((p) => p.existing).map((p) => p.name)).toEqual(['oStart', 'oEnd'])
    views.clear()
    const m = await mount(<JunctionLines plan={plan} binding={bindingLengths(plan, planTemplates(plan, input))} listNames={new Map()} onRenamePrimer={() => undefined} />)
    await settled(async () => {
      for (let i = 0; i < 10 && views.size < plan.junctions.length; i++) await new Promise((r) => setTimeout(r, 0))
    })
    const drawn = plan.junctions.map((_, i) => views.get(`cc-junction-${i}`) as ViewProps)
    await m.unmount()
    expect(drawn).toHaveLength(2)
    const bars = drawn.flatMap((v) => Object.values(v.sequenceData.features).map((f) => ({ view: v, bar: f })))
    for (const [name, sequence] of [['oStart', oStart], ['oEnd', oEnd]] as const) {
      const found = bars.filter((b) => b.bar.name === name)
      expect(found, `${name} is drawn in one junction line`).toHaveLength(1)
      const { view, bar } = found[0]
      // the whole oligo, 5' to 3', is what a click on its bar copies
      expect(view.copyOverride?.({ start: bar.start, end: bar.end })).toBe(sequence.toUpperCase())
      // an oligo of the lab keeps its name: no rename from its bar
      expect(view.renameFeature?.(bar) ?? null).toBeNull()
    }
  })
})
