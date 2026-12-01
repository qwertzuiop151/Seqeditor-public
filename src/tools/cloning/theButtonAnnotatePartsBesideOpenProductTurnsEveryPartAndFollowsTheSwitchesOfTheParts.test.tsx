// Issue #219 (29.11.2026, his wish: one button next to Open product instead of a tick for every single part). The wiring of the button of Custom cloning (PlanResult.tsx) is mounted here without a plan: the
// parts list with its switches, and the button made as PlanResult makes it (`annotateStateOf` of the live flags, `setAnnotateParts`), both on the one store of the list. A click flips every part, a part added
// afterwards follows the setting, the switch of a single part is the exception and changes the word on the button. What the product then holds is the per-part flags (cloningProduct, its own tests).
import { createElement, useSyncExternalStore } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { AnnotateAllButton } from '../../ui/AnnotateSwitch'
import { annotateStateOf } from '../../ui/annotateState'
import { addAssemblyPart, getAssemblyParts, replaceAssemblyParts, resetAssemblyPartsCache, setAnnotateParts, subscribeAssemblyParts } from './assemblyParts'
import PartsColumn from './PartsColumn'

function Wiring() {
  const parts = useSyncExternalStore(subscribeAssemblyParts, getAssemblyParts)
  return createElement(
    'div',
    null,
    createElement(PartsColumn, { parts, plan: null, pins: {}, onPin: () => undefined, overhangsChoosable: false }),
    createElement(AnnotateAllButton, { thing: 'parts', state: annotateStateOf(parts.map((p) => !!p.unmarked), true), onSet: setAnnotateParts }),
  )
}

describe('the button "Annotate parts" of Custom cloning', () => {
  const store = new Map<string, string>()
  let mounted: { unmount: () => Promise<void> } | null = null
  beforeEach(async () => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {})
    resetAssemblyPartsCache()
    replaceAssemblyParts([
      { name: 'A', sequence: 'ACGTACGTAC', source: 'x' },
      { name: 'B', sequence: 'GGGGCCCCAA', source: 'x' },
      { name: 'C', sequence: 'TTTTAAAACC', source: 'x' },
    ])
    mounted = await mount(createElement(Wiring))
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const button = (): ShimNode => everyNode(dom.document.body).find((n) => n.attributes?.['data-annotate-state'] !== undefined)!
  const word = () => button().textContent
  const boxes = (): ShimNode[] => everyNode(dom.document.body).filter((n) => n.tagName === 'INPUT' && n.attributes?.type === 'checkbox')
  const ticked = () => boxes().map((b) => !!b.checked)
  const press = () => settled(() => void dom.fire(button(), 'click'))
  // the click of a browser flips the box before it reports it
  const tick = (box: ShimNode) =>
    settled(() => {
      box.type = 'checkbox'
      box.checked = !box.checked
      dom.fire(box, 'click')
    })
  const flags = () => getAssemblyParts().map((p) => !!p.unmarked)

  it('says in words that every part is written: "Annotate parts: on", with the tooltip that says what it does', () => {
    expect(word()).toBe('Annotate parts: on')
    expect(ticked()).toEqual([true, true, true])
    expect(button().attributes?.title).toBe('Turns the feature named after each part on or off for all parts at once; parts added later follow the setting, and the switch of a single part is the exception.')
  })

  it('a click turns every part off: the word, every checkbox and the flags of the list say so; a second click turns every part on', async () => {
    await press()
    expect(word()).toBe('Annotate parts: off')
    expect(ticked()).toEqual([false, false, false])
    expect(flags()).toEqual([true, true, true])
    await press()
    expect(word()).toBe('Annotate parts: on')
    expect(ticked()).toEqual([true, true, true])
    expect(flags()).toEqual([false, false, false])
  })

  it('the switch of a single part is the exception: the word changes to "some", a click on it turns every part on', async () => {
    await tick(boxes()[1])
    expect(flags()).toEqual([false, true, false])
    expect(word()).toBe('Annotate parts: some')
    await press()
    expect(word()).toBe('Annotate parts: on')
    expect(flags()).toEqual([false, false, false])
  })

  it('a part added after "off" follows it (its checkbox is off, the word stays "off"); after "on" it is written', async () => {
    await press()
    await settled(() => void addAssemblyPart({ name: 'D', sequence: 'ACACACACAC', source: 'y' }))
    expect(ticked()).toEqual([false, false, false, false])
    expect(word()).toBe('Annotate parts: off')
    await press()
    await settled(() => void addAssemblyPart({ name: 'E', sequence: 'CACACACACA', source: 'y' }))
    expect(ticked()).toEqual([true, true, true, true, true])
    expect(word()).toBe('Annotate parts: on')
  })

  it('a single part switched on after "off" is the exception: "some"; a part added then still follows the setting (off)', async () => {
    await press()
    await tick(boxes()[0])
    expect(flags()).toEqual([false, true, true])
    expect(word()).toBe('Annotate parts: some')
    await settled(() => void addAssemblyPart({ name: 'D', sequence: 'ACACACACAC', source: 'y' }))
    expect(flags()).toEqual([false, true, true, true])
    expect(word()).toBe('Annotate parts: some')
  })

  it('keeps its width in every state, so that the button beside it does not move (the width of its widest word is reserved)', () => {
    expect((button() as unknown as { style?: Record<string, string> }).style?.minWidth).toBe('12.5em')
  })
})

describe('where the buttons stand (source guard: the views reach the stylesheet of OVE, which the node tests cannot load)', () => {
  const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')

  // the Save button of the window stands between them since 01.12.2026 (his order: Open product, Save assembly, Annotate parts)
  it('in Custom cloning it stands after Open product and the Save button, before Open assembly map, and is no blue button', () => {
    const src = read('PlanResult.tsx')
    expect(src).toMatch(/Open product\n\s+<\/button>\n\s+\{\/\*[^\n]*\*\/\}\n\s+<SaveWindowButton what="assembly" blockedReason=\{saveBlockedReason\} \/>\n\s+\{\/\*[^\n]*\*\/\}\n\s+<AnnotateAllButton thing="parts" state=\{annotateStateOf\(parts\.map\(\(p\) => !!p\.unmarked\), true\)\} onSet=\{setAnnotateParts\} \/>\n\s+<button type="button" className=\{opensAMap\('bp3-button bp3-small'\)\} onClick=\{openAssemblyMap\}/)
  })

  // revised 29.11.2026 (his decision: the setting is independent of Clear): the clearing of the assembly used to bring the setting back to on
  it('in Golden Gate it stands after Open product and the Save button, and the clearing of the assembly leaves the setting as it is', () => {
    const src = read('../goldengate/GoldenGateView.tsx')
    expect(src).toMatch(/Open product\n\s+<\/button>\n\s+\{\/\*[^\n]*\*\/\}\n\s+<SaveWindowButton what="assembly" blockedReason=\{saveBlockedReason\} \/>\n\s+\{\/\*[^\n]*\*\/\}\n\s+<AnnotateAllButton\n\s+thing="parts"/)
    const clear = src.slice(src.indexOf('const clearAssembly = async () => {'), src.indexOf('// A one-way reaction leaves no recognition site'))
    expect(clear).toMatch(/setSelected\(\[\]\)\n\s+setProductName\(''\)/)
    expect(clear).not.toContain('setAnnotateParts')
  })

  it('in the Designer it stands in the title bar, directly before Send to Custom cloning', () => {
    const src = read('../../designer/DesignEditor.tsx')
    expect(src).toMatch(/<AnnotateAllButton thing="blocks" state=\{annotateStateOf\(unmarkedFlagsOfBlocks\(design\), design\.annotateBlocks !== false\)\} onSet=\{\(on\) => edit\(setAnnotateAllBlocks\(design, on\)\)\} \/>\n\s+\{\/\*[^\n]*\*\/\}\n\s+<button\n\s+type="button"\n\s+onClick=\{\(\) => void doSend\(\)\}/)
  })

  it('the button is a normal one: never blue (blue is the one next required step, a project rule)', () => {
    const src = read('../../ui/AnnotateSwitch.tsx')
    const at = src.indexOf('export function AnnotateAllButton')
    expect(at).toBeGreaterThan(-1)
    expect(src.slice(at)).not.toMatch(/intent-primary/)
    expect(src.slice(at)).toMatch(/className="bp3-button bp3-small"/)
  })
})
