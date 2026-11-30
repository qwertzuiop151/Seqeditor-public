// A document a module made (the product and the assembly map of a cloning plan, the product of a Golden Gate assembly) opens with the enzymes the module used ticked, so that its cut sites are shown at once
// (30.11.2026). The seed is NOT a user change: nothing is stored for the construct until the user changes the ticks, and the seed wins over what is remembered under the same name.
// Real code: enzymeFilterController and enzymeSelectionStore over a real redux store whose subscribers run synchronously inside dispatch, as the app's store does (the setup of constructEnzymeMemory.test.ts).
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
import { addEnzymesToFilter, initConstructEnzymeMemory, readFilter, seedFilterForEditor, unregisterEditor } from './enzymeFilterController'
import { loadConstructSelection, rememberedConstructCount } from './enzymeSelectionStore'

let n = 0
const freshEditor = () => `doc-${++n}`
const shown = (ed: string) => readFilter(store, ed).map((e) => e.label)

beforeEach(() => {
  installLocalStorageMock()
  initConstructEnzymeMemory(store)
})

describe('a document made by a module opens with the enzymes of the module ticked', () => {
  it('control: without enzymes a new window shows no cut sites (FB-32)', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'assembly of 3 parts.gb')
    expect(shown(ed)).toEqual([])
    unregisterEditor(ed)
  })

  it('shows the cut sites of the enzymes it is given, under the names it is given, each once', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'assembly of 3 parts.gb', ['BsaI', 'BpiI', ' BsaI '])
    expect(shown(ed)).toEqual(['BsaI', 'BpiI'])
    unregisterEditor(ed)
  })

  it('stores nothing for the construct (the seed is no user change), and the first change of the user is stored as one', () => {
    const ed = freshEditor()
    seedFilterForEditor(ed, store, 'assembly of 3 parts.gb', ['BsaI'])
    expect(loadConstructSelection('assembly of 3 parts.gb')).toBeNull()
    expect(rememberedConstructCount()).toBe(0)
    addEnzymesToFilter(['EcoRI'], store, ed)
    expect(loadConstructSelection('assembly of 3 parts.gb')?.map((e) => e.label)).toEqual(['BsaI', 'EcoRI'])
    unregisterEditor(ed)
  })

  it('wins over what is remembered under the same name: the product of another plan opens with ITS enzymes', () => {
    const first = freshEditor()
    seedFilterForEditor(first, store, 'assembly of 3 parts.gb')
    addEnzymesToFilter(['EcoRI'], store, first)
    unregisterEditor(first)
    const second = freshEditor()
    seedFilterForEditor(second, store, 'assembly of 3 parts.gb', ['BsmBI'])
    expect(shown(second)).toEqual(['BsmBI'])
    unregisterEditor(second)
  })

  it('an empty list of enzymes (a plan that uses none) is the plain seed: what is remembered under the name comes back', () => {
    const first = freshEditor()
    seedFilterForEditor(first, store, 'assembly of 3 parts.gb')
    addEnzymesToFilter(['EcoRI'], store, first)
    unregisterEditor(first)
    const again = freshEditor()
    seedFilterForEditor(again, store, 'assembly of 3 parts.gb', [])
    expect(shown(again)).toEqual(['EcoRI'])
    unregisterEditor(again)
  })
})
