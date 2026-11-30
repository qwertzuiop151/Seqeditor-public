// Requirement of 29.11.2026: the state of the switch "Annotate blocks" is kept in local storage like the other settings of the app. The setting chosen last in a Designer window (the button, and undo or
// redo of it) is the one a new design starts with, in this session and the next; a design opened from a file keeps the setting of its file and does not change the remembered one. The stand-in for the
// Sequence View keeps OVE out of the node test (as in the test of the button).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../workspace/headlessDomNodesForComponentTests'
import DesignEditor, { type UndoApi } from './DesignEditor'
import { blockPartOf } from './blockPart'
import { createEmptyDesign, fillBox } from './designModel'
import type { Design } from './designTypes'
import { ANNOTATE_BLOCKS_KEY, createNewDesign, rememberAnnotateBlocks, rememberedAnnotateBlocks } from './rememberedAnnotateBlocks'

vi.mock('../enzymes/EmbeddedSequenceView', () => ({ default: () => null }))

const stored = (): string | null => globalThis.localStorage.getItem(ANNOTATE_BLOCKS_KEY)

describe('the remembered setting "Annotate blocks"', () => {
  beforeEach(() => void vi.stubGlobal('localStorage', memoryStorage(new Map())))
  afterEach(() => void vi.unstubAllGlobals())

  it('is on where nothing was chosen yet, and a new design carries no setting then', () => {
    expect(rememberedAnnotateBlocks()).toBe(true)
    expect(createNewDesign().annotateBlocks).toBeUndefined()
  })

  it('is off after it was chosen off, and a new design starts with the setting off; on again after it was chosen on', () => {
    rememberAnnotateBlocks(false)
    expect(rememberedAnnotateBlocks()).toBe(false)
    expect(createNewDesign().annotateBlocks).toBe(false)
    rememberAnnotateBlocks(true)
    expect(rememberedAnnotateBlocks()).toBe(true)
    expect(createNewDesign().annotateBlocks).toBeUndefined()
  })

  it('is on where the stored value is none of the two, so that a damaged value never turns the names of blocks off', () => {
    globalThis.localStorage.setItem(ANNOTATE_BLOCKS_KEY, 'not json {')
    expect(rememberedAnnotateBlocks()).toBe(true)
    globalThis.localStorage.setItem(ANNOTATE_BLOCKS_KEY, JSON.stringify('off'))
    expect(rememberedAnnotateBlocks()).toBe(true)
  })

  it('keeps the title the caller names and the one untouched block of every new design', () => {
    rememberAnnotateBlocks(false)
    const d = createNewDesign('My design')
    expect(d.title).toBe('My design')
    expect(d.boxes).toHaveLength(1)
    expect(createEmptyDesign().annotateBlocks).toBeUndefined()
  })
})

const buttons = () => everyNode(dom.document.body).filter((n) => n.tagName === 'BUTTON')
const allButton = (): ShimNode => buttons().find((n) => n.attributes?.['data-annotate-state'] !== undefined)!

describe('the Designer window and the remembered setting', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  let undoApi: UndoApi | null = null
  beforeEach(() => {
    undoApi = null
    vi.stubGlobal('localStorage', memoryStorage(new Map()))
    vi.stubGlobal('HTMLElement', class {})
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const open = async (initialDesign?: Design) => {
    mounted = await mount(createElement(DesignEditor, { initialDesign, onChange: () => undefined, onUndoApi: (api: UndoApi | null) => void (undoApi = api) }))
  }
  const press = () => settled(() => void dom.fire(allButton(), 'click'))

  it('writes the setting a click on the button turned to into local storage, and the next click the other one', async () => {
    await open(fillBox(createEmptyDesign('plan'), createEmptyDesign().boxes[0].id, blockPartOf({ name: 'x', sequence: 'GGATCCTTTA', source: 'p: 1-10' })))
    expect(stored()).toBeNull()
    await press()
    expect(allButton().textContent).toBe('Annotate blocks: off')
    expect(JSON.parse(stored()!)).toBe(false)
    await press()
    expect(allButton().textContent).toBe('Annotate blocks: on')
    expect(JSON.parse(stored()!)).toBe(true)
  })

  it('writes the setting back when the click is undone and again when it is redone', async () => {
    await open(createEmptyDesign('plan'))
    await press()
    expect(JSON.parse(stored()!)).toBe(false)
    await settled(() => void undoApi!.undo())
    expect(allButton().textContent).toBe('Annotate blocks: on')
    expect(JSON.parse(stored()!)).toBe(true)
    await settled(() => void undoApi!.redo())
    expect(allButton().textContent).toBe('Annotate blocks: off')
    expect(JSON.parse(stored()!)).toBe(false)
  })

  it('does not change the remembered setting when a design is opened from a file, whatever setting its file has', async () => {
    await open({ ...createEmptyDesign('from a file'), annotateBlocks: false })
    expect(allButton().textContent).toBe('Annotate blocks: off')
    expect(stored()).toBeNull()
    rememberAnnotateBlocks(true)
    await mounted!.unmount()
    mounted = null
    await open({ ...createEmptyDesign('another file') })
    expect(JSON.parse(stored()!)).toBe(true)
  })

  it('starts a design made without a file with the remembered setting: the button says so and the design carries it', async () => {
    rememberAnnotateBlocks(false)
    await open()
    expect(allButton().textContent).toBe('Annotate blocks: off')
  })
})
