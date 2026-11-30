// Issue #219 (29.11.2026): the list of Custom cloning has ONE setting "Annotate parts" beside its name (assemblyParts.ts, a key of its own). `setAnnotateParts` turns every part present in ONE write and is
// the default of a part added later; the switch of a single part is the exception and does not change it; Clear brings it back to on; the hand-over of a design carries the design's setting while every
// block keeps its own switch. Expectations are worked out by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { annotateStateOf } from '../../ui/annotateState'
import {
  ASSEMBLY_PARTS_CHANGED_EVENT,
  addAssemblyPart,
  clearAssemblyParts,
  getAnnotateParts,
  getAssemblyName,
  getAssemblyParts,
  removeAssemblyPart,
  replaceAssemblyParts,
  resetAssemblyPartsCache,
  setAnnotateParts,
  setAssemblyPartUnmarked,
} from './assemblyParts'

const KEY = 'seqeditor.assembly.annotate.v1'
const input = (name: string, extra: { unmarked?: boolean } = {}) => ({ name, sequence: 'ACGTACGTAC', source: `${name}: 1-10`, ...extra })
const flags = () => getAssemblyParts().map((p) => !!p.unmarked)
const stateNow = () => annotateStateOf(flags(), getAnnotateParts())

describe('the setting "Annotate parts" of the list', () => {
  const store = new Map<string, string>()
  let events: string[]
  beforeEach(() => {
    store.clear()
    events = []
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => void events.push(e.type) })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is on where nothing was chosen, and a part added from a map is written as a feature named after it', () => {
    expect(getAnnotateParts()).toBe(true)
    addAssemblyPart(input('a'))
    expect(flags()).toEqual([false])
    expect(stateNow()).toBe('on')
  })

  it('off turns every part present in ONE write (one change event), keeps their other fields, and is stored under a key of its own', () => {
    addAssemblyPart(input('a'))
    addAssemblyPart(input('b'))
    setAssemblyPartUnmarked(getAssemblyParts()[1].id, true) // b is the exception: off already
    addAssemblyPart(input('c'))
    events.length = 0
    setAnnotateParts(false)
    expect(flags()).toEqual([true, true, true])
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['a', 'b', 'c'])
    expect(events).toEqual([ASSEMBLY_PARTS_CHANGED_EVENT])
    expect(store.get(KEY)).toBe('false')
    expect(stateNow()).toBe('off')
    // the stored parts hold the switch as they always did (`um`)
    const stored = JSON.parse(store.get('seqeditor.assembly.parts.v1')!) as { um?: boolean }[]
    expect(stored.map((p) => !!p.um)).toEqual([true, true, true])
  })

  it('a part added after "off" follows it, and so does one made without a choice of its own; one that is switched ON by its input is the exception', () => {
    setAnnotateParts(false)
    addAssemblyPart(input('a'))
    addAssemblyPart(input('b', { unmarked: false }))
    addAssemblyPart(input('c', { unmarked: true }))
    expect(flags()).toEqual([true, false, true])
    expect(stateNow()).toBe('some')
  })

  it('on turns every part present on again, and a part added after it is written', () => {
    setAnnotateParts(false)
    addAssemblyPart(input('a'))
    addAssemblyPart(input('b'))
    setAnnotateParts(true)
    expect(flags()).toEqual([false, false])
    expect(store.get(KEY)).toBe('true')
    addAssemblyPart(input('c'))
    expect(flags()).toEqual([false, false, false])
  })

  it('the switch of a single part is the exception: it changes the state shown, and not the setting parts added later follow', () => {
    addAssemblyPart(input('a'))
    addAssemblyPart(input('b'))
    setAssemblyPartUnmarked(getAssemblyParts()[0].id, true)
    expect(getAnnotateParts()).toBe(true)
    expect(stateNow()).toBe('some')
    addAssemblyPart(input('c'))
    expect(flags()).toEqual([true, false, false])
    // every part switched off one by one reads "off" while the setting still says on: a part added now is written
    setAssemblyPartUnmarked(getAssemblyParts()[1].id, true)
    setAssemblyPartUnmarked(getAssemblyParts()[2].id, true)
    expect(stateNow()).toBe('off')
    expect(getAnnotateParts()).toBe(true)
  })

  it('with no part the button shows the setting, and setting it writes it and says so', () => {
    expect(stateNow()).toBe('on')
    events.length = 0
    setAnnotateParts(false)
    expect(getAssemblyParts()).toEqual([])
    expect(stateNow()).toBe('off')
    expect(events).toEqual([ASSEMBLY_PARTS_CHANGED_EVENT])
    expect(store.get(KEY)).toBe('false')
  })

  it('is read again from storage after a restart', () => {
    setAnnotateParts(false)
    addAssemblyPart(input('a'))
    resetAssemblyPartsCache()
    expect(getAnnotateParts()).toBe(false)
    expect(flags()).toEqual([true])
  })

  // revised 29.11.2026 (his decision: the setting is independent of Clear): Clear used to bring it back to on, and with it the setting the app remembers
  it('Clear and taking out the last part both keep it: the setting belongs to the user, not to the list that is emptied', () => {
    setAnnotateParts(false)
    addAssemblyPart(input('a'))
    removeAssemblyPart(getAssemblyParts()[0].id)
    expect(getAnnotateParts()).toBe(false)
    addAssemblyPart(input('b'))
    expect(flags()).toEqual([true])
    clearAssemblyParts()
    expect(getAssemblyParts()).toEqual([])
    expect(getAnnotateParts()).toBe(false)
    expect(store.get(KEY)).toBe('false')
    addAssemblyPart(input('c'))
    expect(flags()).toEqual([true])
  })
})

describe('the hand-over of a design', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: () => true })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('carries the setting of the design and keeps the switch each block was told (a block switched on in a design that is off for the rest stays written)', () => {
    replaceAssemblyParts([input('p', { unmarked: true }), input('q', { unmarked: false }), input('r', { unmarked: true })], 'plan', false)
    expect(flags()).toEqual([true, false, true])
    expect(getAnnotateParts()).toBe(false)
    expect(getAssemblyName()).toBe('plan')
    addAssemblyPart(input('s')) // a part added afterwards follows the design's setting
    expect(flags()).toEqual([true, false, true, true])
  })

  it('a design that is on turns the setting on, whatever it was before', () => {
    setAnnotateParts(false)
    replaceAssemblyParts([input('p', { unmarked: false })], 'plan', true)
    expect(getAnnotateParts()).toBe(true)
    expect(flags()).toEqual([false])
  })

  it('a replacement that says nothing about the setting leaves it as it is, and a part without a switch of its own follows it', () => {
    setAnnotateParts(false)
    replaceAssemblyParts([input('p'), input('q', { unmarked: false })])
    expect(getAnnotateParts()).toBe(false)
    expect(flags()).toEqual([true, false])
  })
})
