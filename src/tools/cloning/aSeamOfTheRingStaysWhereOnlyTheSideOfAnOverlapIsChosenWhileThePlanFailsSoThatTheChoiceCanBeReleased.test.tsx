// A choice is a promise and must stay in sight (and the other two kinds of choice at a junction): where the plan failed and only the side of a Gibson overlap is fixed (issue #241), the ring keeps the seam
// of that junction, drawn as chosen, and its card keeps the switch with the release button, so that the choice can be taken back. Without a choice and without a plan there is no seam. The ring model is tested directly;
// the parts column is mounted on the DOM stand-in (workspace/headlessDomForComponentTests.ts).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode } from '../../workspace/headlessDomNodesForComponentTests'
import { resetAssemblyPartsCache, type AssemblyPart } from './assemblyParts'
import PartsColumn from './PartsColumn'
import { partsRingOf } from './partsRingModel'
import { randomDna } from './cloningTestSequences'
import type { CloningPlan, Junction } from './cloningTypes'

const parts: AssemblyPart[] = ['A', 'B', 'C'].map((name, i) => ({ id: `p${i + 1}`, name, sequence: randomDna(600 + 50 * i, 5 + i), source: 'x' }))
const ringParts = parts.map((p) => ({ id: p.id, name: p.name, bp: p.sequence.length }))
const none = () => undefined

describe('the ring model where only the side of an overlap is chosen', () => {
  it('keeps the seam of the junction while the plan failed, drawn as chosen, labelled by what it is', () => {
    const model = partsRingOf(ringParts, none, new Set(), none, none, (i) => (i === 1 ? 'left' : undefined))
    expect(model.seams.map((s) => s.kind)).toEqual(['none', 'overlap', 'none'])
    expect(model.seams[1]).toMatchObject({ afterId: 'p2', chosen: true, label: 'overlap' })
  })

  it('has no seam where nothing is chosen and the plan made no junction', () => {
    expect(partsRingOf(ringParts, none, new Set()).seams.every((s) => s.kind === 'none' && !s.chosen)).toBe(true)
  })

  it('marks the seam of an overlap the plan made as chosen where a side is fixed there, and labels it by its length as before', () => {
    const junction = { index: 1, leftPart: 'B', rightPart: 'C', kind: 'overlap', sequence: 'ACGT'.repeat(6), stage: 1, start: 0, gc: 12, where: 'x', afterPart: 1 } as unknown as Junction
    const model = partsRingOf(ringParts, (i) => (i === 1 ? junction : undefined), new Set(), none, none, (i) => (i === 1 ? 'right' : undefined))
    expect(model.seams[1]).toMatchObject({ kind: 'overlap', chosen: true, label: '24 nt' })
    expect(partsRingOf(ringParts, (i) => (i === 1 ? junction : undefined), new Set()).seams[1].chosen).toBe(false)
  })
})

describe('the parts column where the plan failed', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {})
    resetAssemblyPartsCache()
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const show = async (overlapPins: Record<string, string>, chosen: [string, string | null][] = []) => {
    mounted = await mount(
      createElement(PartsColumn, { parts, plan: null as CloningPlan | null, pins: {}, onPin: () => undefined, overhangsChoosable: false, chemistry: 'gibson', overlapChoosable: true, overlapPins, onOverlapSide: (id: string, side: 'left' | 'right' | null) => void chosen.push([id, side]) }),
    )
  }
  const seams = () => everyNode().filter((n) => n.attributes?.role === 'button' && (n.attributes?.['aria-label'] ?? '').startsWith('Junction after '))

  it('offers the seam of the chosen side, and its card holds the switch and the release, which hands the window null', async () => {
    const chosen: [string, string | null][] = []
    await show({ p2: 'right' }, chosen)
    expect(seams().map((n) => n.attributes?.['aria-label'])).toEqual(['Junction after B: overlap, chosen'])
    await settled(() => void dom.fire(seams()[0], 'keydown', { key: 'Enter' }))
    const release = everyNode().find((n) => n.tagName === 'BUTTON' && n.attributes?.['aria-label'] === 'Release the chosen overlap side')
    expect(release).toBeDefined()
    await settled(() => void dom.fire(release!, 'click'))
    expect(chosen).toEqual([['p2', null]])
  })

  it('offers no seam where no side is chosen', async () => {
    await show({})
    expect(seams()).toEqual([])
  })
})
