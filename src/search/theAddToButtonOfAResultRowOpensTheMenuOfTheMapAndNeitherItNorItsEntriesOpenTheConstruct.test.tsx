// Issue #219 (29.11.2026, his wish: add a result of Search library directly to Custom cloning and to a Designer block). The "Add to" button of a result row opens a small menu with the entries of the
// right-click menu of a map, built by the same function when it opens (`addToMenuItems`): "Add to Custom cloning" (or, while a block waits for a sequence, that block) and the blocks of the open
// designs. Each entry runs the one route (addLibraryHitToCloning.ts, stood in for here by spies), and neither the button nor an entry also opens the construct the row stands for: the row answers
// a click and Enter by opening it, and a portal passes the events of its content on to the row it is drawn in. The button itself is shown on the row under the pointer only (his choice R4, 29.11.2026):
// a style rule does that, which the node tests cannot run, so the rule and the classes that carry it are checked as source here, and the real hover in the packaged build (ui-review-library-search-add-to-cloning-steps.mjs).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { click, dom, everyNode, type ShimNode } from '../workspace/headlessDomNodesForComponentTests'

const route = vi.hoisted(() => ({ toAssembly: vi.fn(), toBlock: vi.fn() }))
vi.mock('./addLibraryHitToCloning', () => ({
  addHitToAssembly: (...args: unknown[]) => route.toAssembly(...args),
  addHitToBlock: (...args: unknown[]) => route.toBlock(...args),
}))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cancelWaiting, registerDesignTarget, resetDesignTargetsForTest, waitForSequence } from '../designer/designBlockTargets'
import { fillBox, makeBox } from '../designer/designModel'
import type { Design } from '../designer/designTypes'
import type { QuickOpenFolder } from '../io/quickOpen'
import AddHitMenu, { ADD_BUTTON_LABEL, addButtonTitle, flattenMenu } from './AddHitMenu'
import type { FlatHit, SearchRecord } from './librarySearch'

const record = { folderIdx: 0, folderName: 'Lab', rel: 'parts/pTest.gb', displayName: 'pTest.gb', sequence: 'ACGT', features: [], circular: true, length: 4, comments: [] } as SearchRecord
const hit: FlatHit = { start: 1, end: 4, forward: true, label: 'P1', detail: 'promoter', record }
const folders = [{ name: 'Lab' }] as unknown as QuickOpenFolder[]

const nodes = () => everyNode(dom.document.body)
const button = (): ShimNode => nodes().find((n) => n.attributes?.['aria-haspopup'] === 'menu')!
const entries = () => nodes().filter((n) => n.attributes?.role === 'menuitem')
const menu = () => nodes().find((n) => n.attributes?.role === 'menu')
const entry = (text: string): ShimNode => entries().find((n) => n.textContent === text)!

describe('the "Add to" button of a result row', () => {
  const fired: string[] = []
  // the stand-in has no focus: every focus() is noted, in order
  const focused: unknown[] = []
  const elementPrototype = dom.Element.prototype as { focus?: () => void }
  let mounted: { unmount: () => Promise<void> } | null = null
  const timers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval }
  beforeEach(() => {
    fired.length = 0
    focused.length = 0
    elementPrototype.focus = function (this: unknown) {
      focused.push(this)
    }
    route.toAssembly.mockReset()
    route.toBlock.mockReset()
    resetDesignTargetsForTest()
    // the stand-in window has no timers and no size: the placement of the menu needs both
    Object.assign(dom.window, { setInterval: timers.setInterval, clearInterval: timers.clearInterval, innerHeight: 800, innerWidth: 1200 })
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    cancelWaiting()
    delete elementPrototype.focus
  })

  /** The button inside a row that answers a click and Enter, as a result row does. */
  const open = async (matches?: number) => {
    mounted = await mount(
      createElement(
        'div',
        { onClick: () => fired.push('row click'), onKeyDown: (e: { key: string }) => e.key === 'Enter' && fired.push('row Enter') },
        createElement(AddHitMenu, { hit, mode: 'feature', folders, matches }),
      ),
    )
  }
  const openDesign = (title: string, names: string[], filled: string[] = []) => {
    let design: Design = { designVersion: 1, title, boxes: names.map((n, i) => makeBox({ id: `${title}-${i}`, name: n })) }
    for (const n of filled) design = fillBox(design, `${title}-${names.indexOf(n)}`, { name: 'x', sequence: 'ACGT', source: 'p: 1-4' } as never)
    return registerDesignTarget({ design: () => design, fill: () => true })
  }

  it('says "Add to" and names the destinations and the file in its tooltip (the first of a group of identical finds is the one the row stands for)', async () => {
    await open()
    const b = button()
    expect(b.textContent).toBe(ADD_BUTTON_LABEL)
    expect(b.attributes?.class).toContain('app-hit-add') // the class the style rule that shows it on the hovered row is written for
    expect(ADD_BUTTON_LABEL).toBe('Add to')
    expect(b.attributes?.['aria-expanded']).toBe('false')
    expect(b.attributes?.title).toBe('Add to Custom cloning or a Designer block, from pTest.gb')
    expect(addButtonTitle('pTest.gb', 3)).toBe('Add to Custom cloning or a Designer block, from pTest.gb (first of 3 matches)')
  })

  it('opens a menu with one entry when no design is open: the one that names Custom cloning', async () => {
    await open()
    expect(menu()).toBeUndefined()
    await click(button())
    expect(button().attributes?.['aria-expanded']).toBe('true')
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning'])
  })

  it('with a design open the blocks follow, in design order, a filled one marked; "Add to Designer block" stands as a heading, not as an entry', async () => {
    openDesign('plan', ['Promoter', 'CDS'], ['CDS'])
    await open()
    await click(button())
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning', 'Promoter', 'CDS (filled)'])
    expect(menu()!.textContent).toContain('Add to Designer block')
    expect(nodes().some((n) => n.attributes?.role === 'presentation' && n.textContent === 'Add to Designer block')).toBe(true)
  })

  it('with several designs open each is a heading of its own over its blocks', async () => {
    openDesign('plan A', ['Promoter'])
    openDesign('plan B', ['Gene'])
    await open()
    await click(button())
    const headings = nodes().filter((n) => n.attributes?.role === 'presentation').map((n) => n.textContent)
    expect(headings).toEqual(['Add to Designer block', 'plan A', 'plan B'])
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning', 'Promoter', 'Gene'])
  })

  it('while a block waits for a sequence the first entry says where the part goes (it goes there, not to the list)', async () => {
    const w = openDesign('plan', ['Promoter', 'CDS'])
    waitForSequence(w.key, 'plan-0')
    await open()
    await click(button())
    expect(entries()[0].textContent).toBe('Add to Designer block "Promoter" (plan)')
  })

  it('"Add to Custom cloning" runs the route for this row and closes the menu, and the row is not opened', async () => {
    await open()
    await click(button())
    await click(entry('Add to Custom cloning'))
    expect(route.toAssembly).toHaveBeenCalledTimes(1)
    expect(route.toAssembly).toHaveBeenCalledWith(folders, hit, 'feature')
    expect(route.toBlock).not.toHaveBeenCalled()
    expect(menu()).toBeUndefined()
    expect(fired).toEqual([])
  })

  it('a block runs the route for that block of that design, and the row is not opened', async () => {
    const w = openDesign('plan', ['Promoter', 'CDS'])
    await open()
    await click(button())
    await click(entry('CDS'))
    expect(route.toBlock).toHaveBeenCalledTimes(1)
    expect(route.toBlock).toHaveBeenCalledWith(folders, hit, 'feature', w.key, 'plan-1')
    expect(route.toAssembly).not.toHaveBeenCalled()
    expect(fired).toEqual([])
  })

  it('the button does not open the row, neither by a click nor by Enter', async () => {
    await open()
    await click(button())
    await settled(() => void dom.fire(button(), 'keydown', { key: 'Enter' }))
    expect(fired).toEqual([])
  })

  it('Enter and Space in the menu do not reach the row either', async () => {
    await open()
    await click(button())
    await settled(() => void dom.fire(entries()[0], 'keydown', { key: 'Enter' }))
    await settled(() => void dom.fire(entries()[0], 'keydown', { key: ' ' }))
    await settled(() => void dom.fire(button(), 'keydown', { key: ' ' }))
    expect(fired).toEqual([])
  })

  // the focus is on the button or on an entry once the menu is open (a click focuses a button): Escape pressed there has to reach the document, where the menu listens for it
  // the menu stands at the end of the page, outside the order of the keys: without this the keyboard could not reach its entries
  it('the focus goes into the menu when it opens (the first entry), and back to the button when an entry was chosen or Escape was pressed', async () => {
    openDesign('plan', ['Promoter'])
    await open()
    await click(button())
    expect(focused[focused.length - 1]).toBe(entries()[0])
    await click(entry('Promoter'))
    expect(focused[focused.length - 1]).toBe(button())
    focused.length = 0
    await click(button())
    expect(focused[focused.length - 1]).toBe(entries()[0])
    await settled(() => void dom.fire(entries()[0], 'keydown', { key: 'Escape' }))
    expect(focused[focused.length - 1]).toBe(button())
  })

  it('Escape closes the menu wherever the focus is: on the button, on an entry, or on the page', async () => {
    await open()
    for (const where of ['button', 'entry', 'document'] as const) {
      await click(button())
      expect(menu(), where).toBeDefined()
      const target = where === 'button' ? button() : where === 'entry' ? entries()[0] : (dom.document as unknown as ShimNode)
      await settled(() => void dom.fire(target, 'keydown', { key: 'Escape' }))
      expect(menu(), where).toBeUndefined()
    }
    expect(fired).toEqual([])
  })

  it('a mousedown outside closes the menu; one inside does not; the button opens it again', async () => {
    await open()
    await click(button())
    await settled(() => void dom.fire(menu()!, 'mousedown', { button: 0 }))
    expect(menu()).toBeDefined()
    await settled(() => void dom.fire(dom.document.body, 'mousedown', { button: 0 }))
    expect(menu()).toBeUndefined()
    await click(button())
    expect(menu()).toBeDefined()
    await click(button())
    expect(menu()).toBeUndefined()
  })

  it('the menu is built when it opens: a design opened since is in it, one closed since is not', async () => {
    await open()
    await click(button())
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning'])
    await click(button())
    const w = openDesign('late', ['Block'])
    await click(button())
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning', 'Block'])
    w.unregister()
    await click(button())
    await click(button())
    expect(entries().map((n) => n.textContent)).toEqual(['Add to Custom cloning'])
  })
})

describe('the menu entries in reading order', () => {
  it('a heading is an entry with a submenu, its entries stand one step deeper', () => {
    const rows = flattenMenu([{ text: 'A', onClick: () => undefined }, { text: 'H', submenu: [{ text: 'x', onClick: () => undefined }, { text: 'D', submenu: [{ text: 'y', onClick: () => undefined }] }] }])
    expect(rows.map((r) => [r.text, r.depth, r.heading])).toEqual([['A', 0, false], ['H', 0, true], ['x', 1, false], ['D', 1, true], ['y', 2, false]])
  })
})

describe('where the button stands (source guard: the result view reaches the stylesheet of OVE, which the node tests cannot load)', () => {
  const view = readFileSync(join(__dirname, 'LibrarySearchView.tsx'), 'utf8').replace(/\r\n/g, '\n')
  const menuSource = readFileSync(join(__dirname, 'AddHitMenu.tsx'), 'utf8').replace(/\r\n/g, '\n')

  it('every row of the table has it in a last column of its own: the row of a group and each member of an expanded group', () => {
    expect(view).toMatch(/<AddHitMenu hit=\{h\} mode=\{mode\} folders=\{folders\} matches=\{g\.count\} \/>/)
    expect(view).toMatch(/<AddHitMenu hit=\{m\} mode=\{mode\} folders=\{folders\} \/>/)
    // the column is in the template, the minimum width and the header (an empty cell that does not sort and does not resize)
    expect(view).toMatch(/join\(' '\) \+ ` \$\{ADD_W\}px`/)
    expect(view).toMatch(/\+ ADD_W\n/)
    expect(view).toMatch(/\)\)\}\n\s+<span \/>\n\s+<\/div>/)
  })

  it('both kinds of row carry the class the button is shown by, and the button holds no state of its own for it (the style rule does it, no re-render per row under the pointer)', () => {
    expect(view.match(/className="app-hit-row"/g)).toHaveLength(2)
    expect(menuSource).toMatch(/className="bp3-button bp3-small app-hit-add"/)
    expect(menuSource).not.toMatch(/onMouseEnter|onMouseLeave|hovered|isHover/)
  })

  it('the button is invisible by opacity, so that its place is kept and it stays in the order of the keys, and it is shown on the row under the pointer, on a row with the focus in it, and while its menu is open', () => {
    const css = readFileSync(join(__dirname, '../index.css'), 'utf8').replace(/\r\n/g, '\n')
    const from = css.indexOf('.app-hit-add {')
    expect(from).toBeGreaterThan(-1)
    const rules = css.slice(from, css.indexOf('}', css.indexOf('.app-hit-add[aria-expanded', from)) + 1)
    expect(rules).toMatch(/^\.app-hit-add \{\n {2}opacity: 0;/)
    expect(rules).toMatch(/\.app-hit-row:hover \.app-hit-add,\n\.app-hit-row:focus-within \.app-hit-add,\n\.app-hit-add\[aria-expanded='true'\] \{\n {2}opacity: 1;\n\}/)
    // never display or visibility: either would move the columns when the button appears, or take it out of the order of the keys
    expect(rules).not.toMatch(/display|visibility/)
  })

  it('the menu has the entries of the map\'s menu from the one function, and no text of them of its own; the part is made and placed by the route, not here', () => {
    expect(menuSource).toMatch(/addToMenuItems\(/)
    // the tooltip of the button names the destinations; no ENTRY of the menu is written here
    expect(menuSource).not.toMatch(/text: ['"`]/)
    expect(menuSource).not.toContain('ADD_TO_CUSTOM_CLONING_LABEL')
    expect(menuSource).not.toMatch(/addAssemblyPart|partOfSequenceData|fillDesignBlock|fillWaitingBlock/)
    expect(menuSource).toMatch(/useMenuUnderButton\(/)
  })
})
