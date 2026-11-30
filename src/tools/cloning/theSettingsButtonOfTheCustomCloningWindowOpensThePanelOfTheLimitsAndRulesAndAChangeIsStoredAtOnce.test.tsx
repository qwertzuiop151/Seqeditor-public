// The button "Settings" in the header of the Custom cloning window opens the panel of the limits and rules the planners work with (CloningSettings.tsx, 30.11.2026): every settable rule in its group with its value and
// its default, a change stored at once, the defaults restored by one button, rules that contradict each other named, and Escape closing the panel. The real component is mounted with react-dom on the DOM stand-in
// (headlessDomForComponentTests.ts); the stand-in's document has no `oninput`, so the input event is declared before react-dom loads.
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, pressKey, settled } from '../../workspace/headlessDomForComponentTests'
import { click, dom, everyNode, pageText, typeIntoField, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import CloningSettings from './CloningSettings'
import { CLONING_RULES_KEY, RULE_FIELDS, RULE_GROUPS } from './cloningRuleSettings'
import { DEFAULT_RULES } from './cloningTypes'

describe('the settings panel of the Custom cloning window', () => {
  const store = new Map<string, string>()
  let mounted: { unmount: () => Promise<void> } | null = null
  beforeEach(async () => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {})
    mounted = await mount(createElement(CloningSettings))
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })

  const all = () => everyNode(dom.document.body)
  const button = (label: string) => all().find((n) => n.tagName === 'BUTTON' && n.textContent === label)!
  const panel = () => all().find((n) => n.attributes?.role === 'dialog')
  const input = (label: string): ShimNode => all().find((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === label)!
  const open = () => click(button('Settings'))
  const stored = () => (store.get(CLONING_RULES_KEY) ? JSON.parse(store.get(CLONING_RULES_KEY)!) : null)

  it('is closed until the button is pressed, and the button says what it is', () => {
    expect(button('Settings')).toBeTruthy()
    expect(panel()).toBeUndefined()
    expect(button('Settings').attributes?.['aria-expanded']).toBe('false')
  })

  it('shows every settable rule in its group, with its value and its default', async () => {
    await open()
    expect(panel()!.attributes?.['aria-label']).toBe('Custom cloning settings')
    expect(button('Settings').attributes?.['aria-expanded']).toBe('true')
    const headings = everyNode(panel()!).filter((n) => n.tagName === 'H4').map((n) => n.textContent)
    expect(headings).toEqual([...RULE_GROUPS])
    for (const f of RULE_FIELDS) {
      const field = input(f.label)
      expect(field, f.label).toBeTruthy()
      expect(field.value, f.label).toBe(String(DEFAULT_RULES[f.key]))
    }
    expect(pageText()).toContain('default 10')
    expect(pageText()).toContain('nt, default 120')
  })

  it('stores a change at once, as the one setting that differs, and takes it away when the value is the default again', async () => {
    await open()
    await typeIntoField(input('Minimum G/C in the annealing part'), '8', 'number')
    expect(stored()).toEqual({ minAnnealGc: 8 })
    await typeIntoField(input('Minimum G/C in the last five nt'), '2', 'number')
    expect(stored()).toEqual({ minAnnealGc: 8, clampGc: 2 })
    await typeIntoField(input('Minimum G/C in the annealing part'), '10', 'number')
    expect(stored()).toEqual({ clampGc: 2 })
  })

  it('does not take a draft that is no number in range: nothing is stored for it', async () => {
    await open()
    await typeIntoField(input('Minimum G/C in the last five nt'), '', 'number')
    expect(stored()).toBeNull()
    await typeIntoField(input('Minimum G/C in the last five nt'), '2.5', 'number')
    expect(stored()).toBeNull()
  })

  it('restores the defaults with one button, which is not offered while every rule has its default', async () => {
    await open()
    const restore = () => button('Restore defaults')
    expect(restore().attributes?.disabled).toBe('')
    await typeIntoField(input('Longest oligo'), '100', 'number')
    expect(stored()).toEqual({ maxPrimerLen: 100 })
    expect(restore().attributes?.disabled).toBeUndefined()
    // pressing the button takes the focus from the field that was typed into, which then shows the value in force
    await settled(() => void dom.fire(input('Longest oligo'), 'focusout'))
    await click(restore())
    expect(stored()).toBeNull()
    expect(input('Longest oligo').value).toBe('120')
    expect(restore().attributes?.disabled).toBe('')
  })

  it('names settings that contradict each other', async () => {
    await open()
    expect(pageText()).not.toContain('The shortest overlap is longer')
    await typeIntoField(input('Shortest overlap'), '50', 'number')
    await typeIntoField(input('Longest overlap tried'), '30', 'number')
    expect(pageText()).toContain('The shortest overlap is longer than the longest overlap tried.')
  })

  it('closes with Escape', async () => {
    await open()
    expect(panel()).toBeTruthy()
    pressKey('Escape')
    await click(button('Settings')).then(() => undefined)
    // pressing Escape closed it and the click opened it again: the panel is there exactly once more
    expect(all().filter((n) => n.attributes?.role === 'dialog')).toHaveLength(1)
  })
})
