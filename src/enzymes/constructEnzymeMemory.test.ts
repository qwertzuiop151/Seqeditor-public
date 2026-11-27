// The per-construct enzyme memory (issue #68) remembers what the user ticked, under the file the window holds NOW (whole-app review
// 22.11.2026, findings enzymes-data-and-logic-01 and -02).
//
//  01: opening a file wrote an entry for it, an empty one, because the seed was dispatched before the watcher knew what had been seeded.
//      Every opened construct took one of the 300 slots, and 300 opens later a real selection had been pushed out.
//  02: the key was set once, at load. After Save As the selection went on being stored under the OLD file, and a new sequence saved to a
//      file was never stored at all.
//
// Real code: enzymeFilterController and enzymeSelectionStore over a real redux store whose subscribers run synchronously inside dispatch,
// as the app's store does. OVE is replaced by the one action creator the controller uses (the bundle needs a browser).
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@teselagen/ove', () => ({
  actions: { filteredRestrictionEnzymesUpdate: (payload: unknown, meta: unknown) => ({ type: 'FILTER', payload, meta }) },
  updateEditor: () => {},
}))
vi.mock('../ove/store', async () => {
  const { legacy_createStore } = await import('redux')
  type State = { VectorEditor: Record<string, { restrictionEnzymes?: { filteredRestrictionEnzymes?: unknown } }> }
  const reducer = (state: State = { VectorEditor: {} }, a: { type: string; payload?: unknown; meta?: { editorName?: string } }): State => {
    const ed = a.meta?.editorName
    if (a.type !== 'FILTER' || !ed) return state
    return { VectorEditor: { ...state.VectorEditor, [ed]: { ...state.VectorEditor[ed], restrictionEnzymes: { filteredRestrictionEnzymes: a.payload } } } }
  }
  return { default: legacy_createStore(reducer as never) }
})

import store from '../ove/store'
import { installLocalStorageMock } from './localStorageMock'
import { addEnzymesToFilter, initConstructEnzymeMemory, readFilter, rekeyEditorConstruct, removeFilterEntry, seedFilterForEditor, unregisterEditor } from './enzymeFilterController'
import { MAX_REMEMBERED_CONSTRUCTS, constructKey, loadConstructSelection, rememberedConstructCount } from './enzymeSelectionStore'

const values = (key: string) => loadConstructSelection(key)?.map((e) => e.value) ?? null
let n = 0
const freshEditor = () => `doc-${++n}`

beforeEach(() => {
  installLocalStorageMock()
  initConstructEnzymeMemory(store)
})

describe('opening a construct does not write into the enzyme memory', () => {
  it('control: a tick is remembered and comes back when the construct is opened again', () => {
    const a = freshEditor()
    seedFilterForEditor(a, store, 'c:/lib/a.gb')
    addEnzymesToFilter(['EcoRI'], store, a)
    unregisterEditor(a)
    expect(values('c:/lib/a.gb')).toEqual(['ecori'])
    const again = freshEditor()
    seedFilterForEditor(again, store, 'c:/lib/a.gb')
    expect(readFilter(store, again).map((e) => e.value)).toEqual(['ecori'])
    unregisterEditor(again)
  })

  it('a construct that is opened and closed without a tick leaves no entry', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'c:/lib/untouched.gb')
    unregisterEditor(ed)
    expect(loadConstructSelection('c:/lib/untouched.gb')).toBeNull()
    expect(rememberedConstructCount()).toBe(0)
  })

  it('opening a construct again does not rewrite its entry either (its place in the eviction order is the last TICK)', () => {
    const a = freshEditor()
    seedFilterForEditor(a, store, 'c:/lib/a.gb')
    addEnzymesToFilter(['EcoRI'], store, a)
    unregisterEditor(a)
    const before = localStorage.getItem('seqeditor.enzymeSelection.byConstruct.v1')
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000) // a rewrite would carry a new time
    const again = freshEditor()
    seedFilterForEditor(again, store, 'c:/lib/a.gb')
    unregisterEditor(again)
    later.mockRestore()
    expect(localStorage.getItem('seqeditor.enzymeSelection.byConstruct.v1')).toBe(before)
  })

  it('300 further constructs opened without a tick do not push a remembered selection out', () => {
    const a = freshEditor()
    seedFilterForEditor(a, store, 'c:/lib/a.gb')
    addEnzymesToFilter(['EcoRI'], store, a)
    unregisterEditor(a)
    for (let i = 0; i < MAX_REMEMBERED_CONSTRUCTS; i++) {
      const ed = freshEditor()
      seedFilterForEditor(ed, store, `c:/lib/other-${i}.gb`)
      unregisterEditor(ed)
    }
    expect(values('c:/lib/a.gb')).toEqual(['ecori'])
    expect(rememberedConstructCount()).toBe(1)
  })

  it('a selection the user emptied is remembered as empty', () => {
    const a = freshEditor()
    seedFilterForEditor(a, store, 'c:/lib/a.gb')
    addEnzymesToFilter(['EcoRI'], store, a)
    removeFilterEntry('ecori', store, a)
    unregisterEditor(a)
    expect(values('c:/lib/a.gb')).toEqual([])
  })
})

describe('the memory follows the file a window is saved as', () => {
  it('Save As: later ticks belong to the new file, the old file keeps what it had', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, constructKey('C:/lib/A.gb', 'A.gb'))
    addEnzymesToFilter(['EcoRI'], store, ed)
    // Save As B.gb: what the Workspace calls after a save that succeeded
    rekeyEditorConstruct(ed, constructKey('C:/lib/B.gb', 'B.gb'), store)
    expect(values('c:/lib/b.gb')).toEqual(['ecori']) // the new file opens the way the window looks
    addEnzymesToFilter(['BamHI'], store, ed)
    unregisterEditor(ed)
    expect(values('c:/lib/b.gb')).toEqual(['ecori', 'bamhi'])
    expect(values('c:/lib/a.gb')).toEqual(['ecori'])
  })

  it('a new sequence saved to a file is remembered from then on', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, constructKey(undefined, 'Untitled sequence')) // '' = not remembered
    addEnzymesToFilter(['EcoRI'], store, ed)
    expect(rememberedConstructCount()).toBe(0)
    rekeyEditorConstruct(ed, constructKey('C:/lib/X.gb', 'X.gb'), store)
    addEnzymesToFilter(['BamHI'], store, ed)
    unregisterEditor(ed)
    expect(values('c:/lib/x.gb')).toEqual(['ecori', 'bamhi'])
  })

  it('a plain save to the same file changes nothing', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'c:/lib/a.gb')
    addEnzymesToFilter(['EcoRI'], store, ed)
    const before = localStorage.getItem('seqeditor.enzymeSelection.byConstruct.v1')
    rekeyEditorConstruct(ed, 'c:/lib/a.gb', store)
    expect(localStorage.getItem('seqeditor.enzymeSelection.byConstruct.v1')).toBe(before)
    unregisterEditor(ed)
  })

  it('Save As with nothing ticked writes no empty entry for a file that has none, and clears the entry of a file that is overwritten', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'c:/lib/a.gb')
    rekeyEditorConstruct(ed, 'c:/lib/new.gb', store)
    expect(loadConstructSelection('c:/lib/new.gb')).toBeNull()
    // another construct had been remembered under the path this window is now saved over
    const other = freshEditor()
    seedFilterForEditor(other, store, 'c:/lib/old.gb')
    addEnzymesToFilter(['XbaI'], store, other)
    unregisterEditor(other)
    rekeyEditorConstruct(ed, 'c:/lib/old.gb', store)
    expect(values('c:/lib/old.gb')).toEqual([])
    unregisterEditor(ed)
  })
})
