// Why this test exists (review of the tests, layer D, finding clt2-01): Ctrl+C on a primer bar of a junction line and the rename of that bar found the oligo by the bar's NAME. The names are the
// user's and two oligos of one plan may carry one (the window marks both and lets it be), so the bar of the forward oligo copied and renamed the REVERSE oligo of the same name, and the tests that
// were there compared names, which cannot tell the two apart. The real JunctionLines is mounted here, with the embedded sequence view replaced by a stand-in that keeps what it was handed (the real
// one needs OVE and its stylesheet, which node cannot load); the two functions the view is given are called as the view calls them: `copyOverride` with the selected range of a bar, `renameFeature`
// with the bar that was double-clicked.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it, vi } from 'vitest'
import JunctionLines from './JunctionLines'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { applyPrimerNames, primerKey } from './primerNames'
import { bindingLengths } from './cloningViewModel'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import type { JunctionFeature } from './junctionLine'

interface ViewProps {
  viewName: string
  sequenceData: { features: Record<string, JunctionFeature> }
  copyOverride: (sel: { start: number; end: number }) => string | null
  renameFeature: (bar: { id: string; name: string; type: string }) => ((name: string) => void) | null
}
const views = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({
  default: (props: { viewName: string }) => {
    views.set(props.viewName, props)
    return null
  },
}))

const parts: CloningPart[] = [
  { id: 'P1', name: 'P1', sequence: randomDna(800, 601, ALL_SITES) },
  { id: 'P2', name: 'P2', sequence: randomDna(700, 602, ALL_SITES) },
  { id: 'P3', name: 'P3', sequence: randomDna(900, 603, ALL_SITES) },
]
const base = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
if (isFailure(base)) throw new Error(base.reason)
// the two oligos of the junction P1 | P2, found by the unique names the planners gave them
const nameOf = (part: string, end: 0 | 1) => base.amplicons.find((a) => a.name === part)!.primers[end]
const reverseOfP1 = base.primers.find((p) => p.name === nameOf('P1', 1))!
const forwardOfP2 = base.primers.find((p) => p.name === nameOf('P2', 0))!
const renamed = applyPrimerNames(base, { [primerKey(reverseOfP1.sequence)]: 'oDC100', [primerKey(forwardOfP2.sequence)]: 'oDC100' })
/** The oligo a bar of the line P1 | P2 stands for: the reverse oligo of P1 is drawn on the minus strand, the forward oligo of P2 on the plus strand. */
const ownOligo = (bar: JunctionFeature) => (bar.strand === -1 ? reverseOfP1 : forwardOfP2)

/** The real junction lines of the plan, mounted; resolves with what the view of the line P1 | P2 was handed, and what the window was told to rename. */
async function mountTheLines() {
  const renames: [string, string][] = []
  const m = await mount(<JunctionLines plan={renamed} binding={bindingLengths(renamed, planTemplates(renamed, parts))} listNames={new Map()} onRenamePrimer={(sequence, name) => void renames.push([sequence, name])} />)
  await settled(async () => {
    for (let i = 0; i < 10 && views.size < renamed.junctions.length; i++) await new Promise((r) => setTimeout(r, 0))
  })
  const at = renamed.junctions.findIndex((j) => j.leftPart === 'P1' && j.rightPart === 'P2')
  const view = views.get(`cc-junction-${at}`) as ViewProps
  expect(view, 'the line of the junction P1 | P2 was handed to the view').toBeDefined()
  const bars = Object.values(view.sequenceData.features).filter((f) => f.type === 'PCR_primer')
  expect(bars.map((b) => [b.name, b.strand]).sort()).toEqual([['oDC100', -1], ['oDC100', 1]])
  return { view, bars, renames, unmount: m.unmount }
}

describe('the two oligos of the junction P1 | P2 carry one name', () => {
  it('set-up: they are two oligos, of two directions and two sequences, under one name', () => {
    const named = renamed.primers.filter((p) => p.name === 'oDC100')
    expect(named.map((p) => p.direction).sort()).toEqual(['forward', 'reverse'])
    expect(reverseOfP1.sequence).not.toBe(forwardOfP2.sequence)
    expect(reverseOfP1.sequence.slice(0, 12)).not.toBe(forwardOfP2.sequence.slice(0, 12))
  })

  it('Ctrl+C on a primer bar copies the whole oligo that bar was drawn from, and leaves a part of the bar to the editor', async () => {
    const { view, bars, unmount } = await mountTheLines()
    let checked = 0
    for (const bar of bars) {
      expect(view.copyOverride({ start: bar.start, end: bar.end }), `strand ${bar.strand}`).toBe(ownOligo(bar).sequence.toUpperCase())
      expect(view.copyOverride({ start: bar.start + 1, end: bar.end }), `a part of the bar, strand ${bar.strand}`).toBeNull()
      checked++
    }
    expect(checked).toBe(2)
    await unmount()
  })

  it('the rename of a primer bar goes to the oligo that bar was drawn from, and the name it has already is no rename', async () => {
    const { view, bars, renames, unmount } = await mountTheLines()
    let checked = 0
    for (const bar of bars) {
      const rename = view.renameFeature({ id: bar.id, name: bar.name, type: bar.type })
      expect(rename, `strand ${bar.strand}`).not.toBeNull()
      renames.length = 0
      rename!('oDC100')
      expect(renames, 'the name it has').toEqual([])
      rename!('oDC200')
      expect(renames, `strand ${bar.strand}`).toEqual([[ownOligo(bar).sequence, 'oDC200']])
      checked++
    }
    expect(checked).toBe(2)
    await unmount()
  })

  it('a stretch of an oligo (its site, overhang, the part that anneals) is no oligo: nothing to rename, and its range copies as the editor copies it', async () => {
    const { view, bars, unmount } = await mountTheLines()
    const stretches = Object.values(view.sequenceData.features).filter((f) => f.type !== 'PCR_primer')
    expect(stretches.length).toBeGreaterThan(0)
    let copied = 0
    for (const s of stretches) {
      expect(view.renameFeature({ id: s.id, name: s.name, type: s.type }), s.name).toBeNull()
      // a stretch that has the range of a primer bar as well (the whole drawn oligo is one stretch) is that primer's copy, any other range is not
      if (!bars.some((b) => b.start === s.start && b.end === s.end)) {
        expect(view.copyOverride({ start: s.start, end: s.end }), s.name).toBeNull()
        copied++
      }
    }
    expect(copied).toBeGreaterThan(0)
    await unmount()
  })
})
