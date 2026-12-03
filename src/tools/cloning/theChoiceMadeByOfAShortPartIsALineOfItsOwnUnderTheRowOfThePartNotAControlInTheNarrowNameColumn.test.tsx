// (Since the ring of the parts the choice stands in the CARD of the part picked, as a block of its own behind the row of the length and the strand.) The choice "Made by" of a short part (PCR, annealed oligos, overlap extension) is a line of its own under the row of the part, the whole width of the list. In the narrow name column of the row three options ran over
// the length and the buttons of the row (seen in the packaged build, 30.11.2026; the layout sheet showed four ways, variant A was chosen). Measured on the real list drawn on the DOM stand-in: where the group of options
// sits in the tree of the entry of its part. Parts of 90, 800 and 700 bases written here: only the part of 90 bases has a choice (the others are longer than overlap extension makes).
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { resetAssemblyPartsCache } from './assemblyParts'
import { randomDna } from './cloningTestSequences'
import PartsColumn from './PartsColumn'

describe('the choice "Made by" in the list of parts', () => {
  const store = new Map<string, string>()
  let mounted: { unmount: () => Promise<void> } | null = null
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

  const groups = (): ShimNode[] => everyNode(dom.document.body).filter((n) => n.attributes?.role === 'radiogroup')
  const upwards = (n: ShimNode): ShimNode[] => (n.parentNode ? [n.parentNode, ...upwards(n.parentNode)] : [])
  const show = async () => {
    const parts = [
      { id: 'a', name: 'Backbone', sequence: randomDna(800, 1), source: 'x' },
      { id: 'b', name: 'Linker', sequence: randomDna(90, 2), source: 'x' },
      { id: 'c', name: 'Cassette', sequence: randomDna(700, 3), source: 'x' },
    ]
    mounted = await mount(createElement(PartsColumn, { parts, plan: null, pins: {}, onPin: () => undefined, overhangsChoosable: false }))
  }

  // the part picked by the keyboard, as the ring takes it (Enter on its segment); the card under the ring is the one of that part
  const pick = async (index: number) => {
    const segment = everyNode(dom.document.body).find((n) => n.attributes?.role === 'button' && (n.attributes?.['aria-label'] ?? '').startsWith(`Part ${index + 1}:`))!
    expect(segment).toBeTruthy()
    await settled(() => void dom.fire(segment, 'keydown', { key: 'Enter' }))
  }

  it('is shown only for the part that has one: the part of 90 bases offers PCR, annealed oligos and overlap extension', async () => {
    await show()
    await pick(0)
    expect(groups()).toEqual([])
    await pick(1)
    expect(groups().map((g) => g.attributes?.['aria-label'])).toEqual(['Made by, Linker'])
    const words = everyNode(groups()[0]).filter((n) => n.attributes?.role === 'radio').map((n) => n.textContent)
    expect(words).toEqual(['PCR', 'Annealed oligos', 'Overlap extension'])
    await pick(2)
    expect(groups()).toEqual([])
  })

  it('is a block of its own in the card of the part, behind the row that holds the length, the strand and the switch, and not inside that row', async () => {
    await show()
    await pick(1)
    const group = groups()[0]
    const card = upwards(group).find((n) => n.attributes?.role === 'group' && (n.attributes?.['aria-label'] ?? '').startsWith('Part 2:'))!
    expect(card).toBeTruthy()
    // the row of the part is the child of the card that holds the strand button of the second part
    const row = card.childNodes.find((c) => everyNode(c).some((n) => n.tagName === 'BUTTON' && n.attributes?.['aria-label'] === 'Reverse complement Linker'))!
    expect(row).toBeTruthy()
    expect(everyNode(row)).not.toContain(group)
    const rowAt = card.childNodes.indexOf(row)
    const groupAt = card.childNodes.findIndex((c) => everyNode(c).includes(group))
    expect(groupAt).toBeGreaterThan(rowAt)
  })

  // the stand-in draws no styles, so what the line does where the list is narrower than its options is read from the file (a source guard, as for the other styles of this window)
  it('wraps where the list is narrower than the options, keeps its caption on one line, and is indented to the name of the part', () => {
    const source = readFileSync(new URL('./MadeByChoice.tsx', import.meta.url), 'utf8')
    expect(source).toMatch(/display: 'flex', flexWrap: 'wrap'/)
    expect(source).toMatch(/whiteSpace: 'nowrap'/)
    // the default indent of the line under the row of a list (22 px index column + 4 px gap + 6 px padding); the card of a part puts it flush with its own edge
    expect(source).toMatch(/padding: '2px 6px 4px 32px'/)
  })
})
