// Requirement of 29.11.2026: the state of the switch "Annotate blocks" / "Annotate parts" is kept in local storage like the other settings of the app. ONE definition serves the Designer, the Golden Gate window
// and the list of Custom cloning (ui/rememberedAnnotateSetting.ts): a setting is on unless the stored value is false; a window writes every change of its own setting after it opened (the button, undo,
// redo) and never the value it opened with; a Golden Gate window opened from a file has the setting of its file. The hook is mounted with react-dom on the DOM stand-in, with a localStorage held in memory.
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { dom, everyNode } from '../workspace/headlessDomNodesForComponentTests'
import { GOLDEN_GATE_ANNOTATE_KEY, openingAnnotateParts } from '../tools/goldengate/rememberedAnnotateParts'
import { readRememberedAnnotateSetting, useRememberAnnotateSetting, writeRememberedAnnotateSetting } from './rememberedAnnotateSetting'

const KEY = 'seqeditor.test.annotateSetting.v1'

beforeEach(() => void vi.stubGlobal('localStorage', memoryStorage(new Map())))
afterEach(() => void vi.unstubAllGlobals())

const stored = (key = KEY): string | null => globalThis.localStorage.getItem(key)

describe('the remembered setting', () => {
  it('is on where nothing is stored, off where false is stored, and on again where the stored value is none of the two', () => {
    expect(readRememberedAnnotateSetting(KEY)).toBe(true)
    writeRememberedAnnotateSetting(KEY, false)
    expect(stored()).toBe('false')
    expect(readRememberedAnnotateSetting(KEY)).toBe(false)
    writeRememberedAnnotateSetting(KEY, true)
    expect(readRememberedAnnotateSetting(KEY)).toBe(true)
    globalThis.localStorage.setItem(KEY, 'not json {')
    expect(readRememberedAnnotateSetting(KEY)).toBe(true)
    globalThis.localStorage.setItem(KEY, JSON.stringify('off'))
    expect(readRememberedAnnotateSetting(KEY)).toBe(true)
  })
})

/** A window with a setting of its own, the way the Golden Gate window and the Designer have one: it follows it with the hook, and a button turns it. */
function Window({ start }: { start: boolean }) {
  const [on, setOn] = useState(start)
  useRememberAnnotateSetting(KEY, on)
  return createElement('button', { onClick: () => setOn(!on) }, on ? 'on' : 'off')
}
const button = () => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON')!

describe('a window that follows its setting with the hook', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
  })
  const open = async (start: boolean) => {
    mounted = await mount(createElement(Window, { start }))
  }
  const press = () => settled(() => void dom.fire(button(), 'click'))

  it('writes nothing for the value it opened with, and the setting after every change of it', async () => {
    await open(false)
    expect(button().textContent).toBe('off')
    expect(stored()).toBeNull()
    await press()
    expect(button().textContent).toBe('on')
    expect(JSON.parse(stored()!)).toBe(true)
    await press()
    expect(JSON.parse(stored()!)).toBe(false)
  })

  it('leaves what is remembered alone when a window opens with another setting (a file with its own setting)', async () => {
    writeRememberedAnnotateSetting(KEY, true)
    await open(false)
    expect(JSON.parse(stored()!)).toBe(true)
  })
})

describe('the setting a Golden Gate window opens with', () => {
  it('is the one chosen last where it was not opened from a file, on where none was chosen yet', () => {
    expect(openingAnnotateParts(undefined)).toBe(true)
    writeRememberedAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY, false)
    expect(openingAnnotateParts(undefined)).toBe(false)
  })

  it('is the setting of its file where it was opened from one, whatever is remembered', () => {
    writeRememberedAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY, false)
    expect(openingAnnotateParts(true)).toBe(true)
    writeRememberedAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY, true)
    expect(openingAnnotateParts(false)).toBe(false)
  })

  it('is kept under its own key, apart from the list of Custom cloning and the Designer', () => {
    expect(GOLDEN_GATE_ANNOTATE_KEY).toBe('seqeditor.goldengate.annotateParts.v1')
  })
})
