// Why this test exists (review of the tests, layer D, finding clt1-09): "draws the explaining line once above the junction lines" was two matches of the source text with no place in them, so a window that drew the line
// once per junction line, or after the lines, passed. The real JunctionLines is mounted here (the embedded sequence view replaced by a stand-in: the real one needs OVE and its stylesheet) and the text the
// window shows is read in the order it stands: the line that says what a stretch named after a part is (OWN_BASES_LEGEND) is there once, before the first junction line, where a junction line draws such
// a stretch, and not at all where none does.
import { mount } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { describe, expect, it, vi } from 'vitest'
import JunctionLines from './JunctionLines'
import { bindingLengths, OWN_BASES_LEGEND } from './cloningViewModel'
import { junctionLine } from './junctionLine'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

vi.mock('../../enzymes/EmbeddedSequenceView', () => ({ default: () => null }))

const text = () => (shim as { document: { body: { textContent: string } } }).document.body.textContent
const occurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1

async function shownFor(plan: CloningPlan, parts: CloningPart[]) {
  const binding = bindingLengths(plan, planTemplates(plan, parts))
  const m = await mount(<JunctionLines plan={plan} binding={binding} onRenamePrimer={() => undefined} />)
  const shown = text()
  await m.unmount()
  return { shown, binding }
}

describe('the line that says what a stretch named after a part is', () => {
  it('stands once above all the junction lines where some lines draw such a stretch', async () => {
    // six parts: the planner puts the overhang a few bases inside the neighbouring part at two of the six junctions (P0 | P1 and P2 | P3), where the first four bases at the seam are not a usable overhang
    const parts: CloningPart[] = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(300 + 40 * i, 100 + i, [], 0.5).toUpperCase() }))
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto', enzymes: ['BpiI', 'BsaI', 'Esp3I', 'SapI'], candidates: true } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const { shown, binding } = await shownFor(plan, parts)
    // set-up: some of the lines draw such a stretch and some do not
    const drawn = plan.junctions.map((j) => {
      const r = junctionLine(plan, j, binding)
      return r.ok && r.line.ownBases
    })
    expect(drawn.filter(Boolean).length).toBeGreaterThan(0)
    expect(drawn.filter((d) => !d).length).toBeGreaterThan(0)
    expect(occurrences(shown, OWN_BASES_LEGEND)).toBe(1)
    // above the lines: before the title of the first junction line
    const first = plan.junctions[0]
    expect(shown.indexOf(OWN_BASES_LEGEND)).toBeGreaterThanOrEqual(0)
    expect(shown.indexOf(OWN_BASES_LEGEND)).toBeLessThan(shown.indexOf(`${first.leftPart} | ${first.rightPart}`))
  })

  it('is not there where no junction line draws such a stretch', async () => {
    const parts: CloningPart[] = [800, 700, 900].map((len, i) => ({ id: 'q' + i, name: 'Q' + i, sequence: randomDna(len, 601 + i, ALL_SITES) }))
    const plan = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const { shown, binding } = await shownFor(plan, parts)
    expect(plan.junctions.length).toBeGreaterThan(0)
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      expect(r.ok && r.line.ownBases, `${j.leftPart} | ${j.rightPart}`).toBe(false)
    }
    expect(occurrences(shown, OWN_BASES_LEGEND)).toBe(0)
    // the lines are there all the same
    expect(shown).toContain('Q0 | Q1')
  })
})
