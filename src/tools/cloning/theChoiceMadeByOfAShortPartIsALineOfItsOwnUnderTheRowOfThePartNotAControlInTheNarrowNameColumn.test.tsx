// The choice "Made by" of a short part (PCR, annealed oligos, overlap extension) is a line of its own under the row of the part, the whole width of the list. In the narrow name column of the row three options ran over
// the length and the buttons of the row (seen in the packaged build, 30.11.2026; the layout sheet showed four ways, variant A was chosen). Measured on the real list drawn on the DOM stand-in: where the group of options
// sits in the tree of the entry of its part. Parts of 90, 800 and 700 bases written here: only the part of 90 bases has a choice (the others are longer than overlap extension makes).
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount } from '../../workspace/headlessDomForComponentTests'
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

  it('is shown only for the part that has one: the part of 90 bases offers PCR, annealed oligos and overlap extension', async () => {
    await show()
    expect(groups().map((g) => g.attributes?.['aria-label'])).toEqual(['Made by, Linker'])
    const words = everyNode(groups()[0]).filter((n) => n.attributes?.role === 'radio').map((n) => n.textContent)
    expect(words).toEqual(['PCR', 'Annealed oligos', 'Overlap extension'])
  })

  it('is drawn behind the row of its part, in the entry of the part, and not inside the row that holds the name, the length and the buttons', async () => {
    await show()
    const group = groups()[0]
    const entry = upwards(group).find((n) => n.attributes?.role === 'listitem')!
    expect(entry).toBeTruthy()
    // the row of the part is the child of the entry that holds the name field of the second part
    const row = entry.childNodes.find((c) => everyNode(c).some((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === 'Name of part 2'))!
    expect(row).toBeTruthy()
    expect(everyNode(row)).not.toContain(group)
    const rowAt = entry.childNodes.indexOf(row)
    const groupAt = entry.childNodes.findIndex((c) => everyNode(c).includes(group))
    expect(groupAt).toBeGreaterThan(rowAt)
  })

  // the stand-in draws no styles, so what the line does where the list is narrower than its options is read from the file (a source guard, as for the other styles of this window)
  it('wraps where the list is narrower than the options, keeps its caption on one line, and is indented to the name of the part', () => {
    const source = readFileSync(new URL('./MadeByChoice.tsx', import.meta.url), 'utf8')
    expect(source).toMatch(/display: 'flex', flexWrap: 'wrap'/)
    expect(source).toMatch(/whiteSpace: 'nowrap'/)
    // 22 px index column + 4 px gap + 6 px padding of the texts under the name
    expect(source).toMatch(/padding: '2px 6px 4px 32px'/)
  })
})
