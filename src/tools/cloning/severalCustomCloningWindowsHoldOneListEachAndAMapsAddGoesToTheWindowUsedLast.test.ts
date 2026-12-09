// Several Custom cloning windows at once (issue #242, a project rule: what can be saved can be open several times; the state of such a window belongs to the window).
//
// The list of parts was ONE store of the app, which every map added to and the one window showed, so a second window was impossible. Each window now has a list of its own (assemblyList.ts), found by the
// payload the Workspace and the window both hold. What is pinned here is what two windows must do: keep their lists apart, give a map's "Add to Custom cloning" to the window used last, remember the list that
// was changed last for the next session, and start the first window with the remembered list and a window beside it empty.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../ove/selectors', () => ({
  getSlice: () => ({ sequenceData: { sequence: 'ACGT'.repeat(100), circular: true, features: {}, primers: {} } }),
}))

import { addRangeToAssembly } from './addToAssembly'
import {
  OPEN_CUSTOM_CLONING_EVENT,
  addAssemblyPart,
  assemblyListOfWindow,
  getAssemblyParts,
  registerAssemblyWindow,
  rememberedAssemblyList,
  resetAssemblyPartsCache,
  targetAssemblyList,
  windowListOf,
  type AssemblyList,
} from './assemblyParts'
import { memoryStorage } from '../../enzymes/localStorageMock'

const input = (name: string) => ({ name, sequence: 'ACGTACGTACGT', source: name })
const names = (list: AssemblyList) => list.getParts().map((p) => p.name)

let store: Map<string, string>
let sent: Event[]
const openWindows: Array<() => void> = []

beforeEach(() => {
  store = new Map<string, string>()
  sent = []
  vi.stubGlobal('localStorage', memoryStorage(store))
  vi.stubGlobal('window', { dispatchEvent: (e: Event) => void sent.push(e), addEventListener: () => undefined, removeEventListener: () => undefined, toastr: { success: () => undefined, warning: () => undefined } })
  resetAssemblyPartsCache()
})
afterEach(() => {
  while (openWindows.length) openWindows.pop()!()
  vi.unstubAllGlobals()
})

/** A window that opens: its list (made from its payload) and the registration the view makes when it mounts. */
function openWindow(payload: object = {}, seed?: Parameters<typeof assemblyListOfWindow>[1]): AssemblyList {
  const list = assemblyListOfWindow(payload, seed)
  openWindows.push(registerAssemblyWindow(list))
  return list
}

describe('the lists of two windows', () => {
  it('are two lists: what is added to one is not in the other, and the same payload is always the same list', () => {
    const payloadA = {}
    const a = openWindow(payloadA)
    const b = openWindow()
    a.add(input('in A'))
    expect(names(a)).toEqual(['in A'])
    expect(names(b)).toEqual([])
    b.add(input('in B'))
    expect(names(a)).toEqual(['in A'])
    expect(names(b)).toEqual(['in B'])
    expect(assemblyListOfWindow(payloadA)).toBe(a)
    expect(windowListOf(payloadA)).toBe(a)
    expect(windowListOf({})).toBeUndefined()
  })

  it('give every part an id of its own across both, so that a plan or a file can name a part by its id', () => {
    const a = openWindow()
    const b = openWindow()
    a.add(input('a1'))
    b.add(input('b1'))
    a.add(input('a2'))
    b.add(input('b2'))
    const ids = [...a.getParts(), ...b.getParts()].map((p) => p.id)
    expect(new Set(ids).size).toBe(4)
  })

  it('tell their own views, and no view of the other', () => {
    const a = openWindow()
    const b = openWindow()
    const heardA: number[] = []
    const heardB: number[] = []
    a.subscribe(() => void heardA.push(a.getParts().length))
    b.subscribe(() => void heardB.push(b.getParts().length))
    a.add(input('x'))
    a.add(input('y'))
    expect(heardA).toEqual([1, 2])
    expect(heardB).toEqual([])
  })

  it('keep the name and the setting "Annotate parts" apart too', () => {
    const a = openWindow()
    const b = openWindow()
    a.replace([input('p1')], 'design A', false)
    expect(a.getName()).toBe('design A')
    expect(a.getAnnotate()).toBe(false)
    expect(b.getName()).toBe('')
    expect(a.getParts()[0].unmarked).toBe(true)
    b.add(input('q1'))
    expect(b.getParts()[0].unmarked).toBeUndefined()
  })
})

describe('the remembered list (what a restart brings back)', () => {
  it('is taken by the FIRST window, and a window opened beside it starts empty', () => {
    addAssemblyPart(input('kept from the last session'))
    resetAssemblyPartsCache() // a restart: the list comes back from the storage
    const first = openWindow()
    const second = openWindow()
    expect(names(first)).toEqual(['kept from the last session'])
    expect(names(second)).toEqual([])
  })

  it('is the list that was changed last, whichever window it was', () => {
    const a = openWindow()
    const b = openWindow()
    a.add(input('a1'))
    b.add(input('b1'))
    b.add(input('b2'))
    expect(names(rememberedAssemblyList())).toEqual(['b1', 'b2'])
    a.add(input('a2'))
    expect(names(rememberedAssemblyList())).toEqual(['a1', 'a2'])
    // and it is what the storage holds: a restart brings the list that was changed last back
    resetAssemblyPartsCache()
    expect(names(rememberedAssemblyList())).toEqual(['a1', 'a2'])
  })

  it('carries the name and the setting of the list that was changed last, not those of another', () => {
    const a = openWindow()
    const b = openWindow()
    a.replace([input('p1'), input('p2')], 'design A', false)
    b.add(input('q1'))
    resetAssemblyPartsCache()
    const remembered = rememberedAssemblyList()
    expect(names(remembered)).toEqual(['q1'])
    expect(remembered.getName()).toBe('')
  })
})

describe('a window opened from a file or from a design', () => {
  it('starts with what it was given, writes it through, and leaves the windows that are open as they are', () => {
    const open = openWindow()
    open.add(input('already here'))
    const seed = { parts: [{ id: 'p40', name: 'from the file', sequence: 'ACGTACGTAC', source: 'file' }], name: 'saved name', annotate: false }
    const fromFile = openWindow({}, seed)
    expect(names(fromFile)).toEqual(['from the file'])
    expect(fromFile.getName()).toBe('saved name')
    expect(fromFile.getAnnotate()).toBe(false)
    expect(names(open)).toEqual(['already here'])
    // the ids of the file are kept, and a part made afterwards gets an id after the highest of them
    fromFile.add(input('later'))
    expect(fromFile.getParts().map((p) => p.id)[0]).toBe('p40')
    expect(Number(fromFile.getParts()[1].id.replace(/\D/g, ''))).toBeGreaterThan(40)
  })
})

describe('where a map\'s "Add to Custom cloning" goes', () => {
  it('to the list of the window used last, and to the remembered list where no window is open', async () => {
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'no window' })
    expect(names(rememberedAssemblyList())).toEqual(['no window'])

    const a = openWindow() // the first window takes the remembered list
    const b = openWindow()
    expect(names(a)).toEqual(['no window'])
    a.touch()
    b.touch()
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'to B' })
    expect(names(b)).toEqual(['to B'])
    expect(names(a)).toEqual(['no window'])
    a.touch() // a click in the window A
    await addRangeToAssembly('doc-1', 'src', { start: 100, end: 160, name: 'to A' })
    expect(names(a)).toEqual(['no window', 'to A'])
    expect(names(b)).toEqual(['to B'])
  })

  it('changes with a change in a window: the window the user last worked in takes the next part', () => {
    const a = openWindow()
    const b = openWindow()
    b.add(input('b1'))
    a.add(input('a1')) // the user worked in A after B
    addAssemblyPart(input('from a map'))
    expect(names(a)).toEqual(['a1', 'from a map'])
    expect(names(b)).toEqual(['b1'])
    expect(targetAssemblyList()).toBe(a)
  })

  it('goes to the other window once the one used last is closed', () => {
    const a = openWindow()
    const closeB = registerAssemblyWindow(openWindow())
    const b = windowListOf({})
    expect(b).toBeUndefined()
    a.touch()
    closeB()
    addAssemblyPart(input('after the close'))
    expect(names(a)).toEqual(['after the close'])
  })

  it('tells the Workspace which list it went to, so that the window that holds it is raised', async () => {
    const a = openWindow()
    const b = openWindow()
    a.touch()
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'x' })
    const asked = sent.find((e) => e.type === OPEN_CUSTOM_CLONING_EVENT) as CustomEvent<{ list: AssemblyList }>
    expect(asked.detail.list).toBe(a)
    b.touch()
    sent.length = 0
    await addRangeToAssembly('doc-1', 'src', { start: 100, end: 160, name: 'y' })
    const again = sent.find((e) => e.type === OPEN_CUSTOM_CLONING_EVENT) as CustomEvent<{ list: AssemblyList }>
    expect(again.detail.list).toBe(b)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['y'])
  })
})
