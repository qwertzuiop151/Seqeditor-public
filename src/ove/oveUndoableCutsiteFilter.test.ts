// Issue #215: "Ctrl+Z ignores some things, e.g. adding enzymes". The shown cut sites were view state outside OVE's undo stack, so
// Ctrl+Z after ticking an enzyme took back the sequence edit made BEFORE it (a stretch of bases had been replaced, the aim was to hide an wanted to hide an
// enzyme again, and the replacement was lost). Fork patch seqEditorUndoableCutsiteFilter makes a user's filter change one undo step.
//
// Real code: OVE's own undo middleware and history reducer are cut out of the fork source and run over a small redux store (the
// bundle as a whole needs a browser). The store's other slices are the minimum the middleware reads.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { legacy_createStore, applyMiddleware } from 'redux'

const root = resolve(__dirname, '../..')

function middlewareFrom(src: string) {
  const start = src.indexOf('const vectorEditorMiddleware = ')
  const end = src.indexOf('}, "vectorEditorMiddleware");')
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const body = src.slice(start, end + '}, "vectorEditorMiddleware");'.length)
  const helpers = {
    __name: <T,>(f: T) => f,
    __spreadValues: (a: object, b: object) => Object.assign(a, b),
    __spreadProps: (a: object, b: object) => Object.assign(a, b),
  }
  return new Function('__name', '__spreadValues', '__spreadProps', `${body}\nreturn vectorEditorMiddleware;`)(helpers.__name, helpers.__spreadValues, helpers.__spreadProps)
}

type Entry = { value: string; label: string }
type Ed = {
  sequenceData: { sequence: string }
  selectionLayer: { start: number; end: number }
  caretPosition: number
  restrictionEnzymes: { filteredRestrictionEnzymes: Entry[] }
  sequenceDataHistory: { past: unknown[]; future: unknown[] }
}
type A = { type: string; payload?: unknown; meta?: { editorName?: string } }

function makeStore(src: string) {
  const ed0: Ed = {
    sequenceData: { sequence: 'AAAACCCC' },
    selectionLayer: { start: -1, end: -1 },
    caretPosition: 0,
    restrictionEnzymes: { filteredRestrictionEnzymes: [] },
    sequenceDataHistory: { past: [], future: [] },
  }
  const reducer = (state: { VectorEditor: Record<string, Ed> } = { VectorEditor: { doc: ed0 } }, a: A) => {
    const name = a.meta?.editorName
    if (!name || !state.VectorEditor[name]) return state
    const ed = state.VectorEditor[name]
    const put = (next: Partial<Ed>) => ({ VectorEditor: { ...state.VectorEditor, [name]: { ...ed, ...next } } })
    const h = ed.sequenceDataHistory
    switch (a.type) {
      case 'SEQUENCE_DATA_UPDATE':
        return put({ sequenceData: a.payload as Ed['sequenceData'] })
      case 'FILTERED_RESTRICTION_ENZYMES_UPDATE':
        return put({ restrictionEnzymes: { filteredRestrictionEnzymes: a.payload as Entry[] } })
      case 'SELECTION_LAYER_UPDATE':
        return put({ selectionLayer: a.payload as Ed['selectionLayer'] })
      case 'CARET_POSITION_UPDATE':
        return put({ caretPosition: a.payload as number })
      // OVE's sequenceDataHistory reducer, as in the bundle
      case 'ADD_TO_UNDO_STACK':
        return put({ sequenceDataHistory: { future: [], past: [...h.past, a.payload] } })
      case 'VE_UNDO_META':
        return put({ sequenceDataHistory: { past: h.past.slice(0, -1), future: h.future.concat(a.payload) } })
      case 'VE_REDO_META':
        return put({ sequenceDataHistory: { future: h.future.slice(0, -1), past: h.past.concat(a.payload) } })
      default:
        return state
    }
  }
  const changed: string[] = []
  const spy = () => (next: (a: A) => unknown) => (a: A) => {
    if (a.type === 'VE_SEQUENCE_CHANGED') changed.push(a.type)
    return next(a)
  }
  const store = legacy_createStore(reducer as never, applyMiddleware(middlewareFrom(src), spy as never))
  const ed = () => (store.getState() as { VectorEditor: Record<string, Ed> }).VectorEditor.doc
  const dispatch = (a: A) => store.dispatch(a as never)
  return { ed, dispatch, changed }
}

const meta = { editorName: 'doc' }
const shown = (e: Ed) => e.restrictionEnzymes.filteredRestrictionEnzymes.map((x) => x.value)

describe.each([
  ['the fork source', readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')],
  ['the bundle the app loads', readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')],
])('Ctrl+Z after showing an enzyme takes the enzyme back, not the edit before it: %s', (_n, src) => {
  it('the reported sequence: replace bases, tick an enzyme, Ctrl+Z hides the enzyme and keeps the replacement; a second Ctrl+Z undoes the replacement', () => {
    const s = makeStore(src)
    s.dispatch({ type: 'SEQUENCE_DATA_UPDATE', payload: { sequence: 'AAAAGGGG' }, meta })
    s.dispatch({ type: 'FILTERED_RESTRICTION_ENZYMES_UPDATE', payload: [{ value: 'ecori', label: 'EcoRI' }], meta: { ...meta, seqEditorUndoable: true } as never })
    expect(shown(s.ed())).toEqual(['ecori'])
    const changedBefore = s.changed.length

    s.dispatch({ type: 'VE_UNDO', meta })
    expect(shown(s.ed())).toEqual([])
    expect(s.ed().sequenceData.sequence).toBe('AAAAGGGG')
    expect(s.changed.length).toBe(changedBefore) // a filter step does not announce a sequence change (dirty marking, autosave)

    s.dispatch({ type: 'VE_UNDO', meta })
    expect(s.ed().sequenceData.sequence).toBe('AAAACCCC')

    s.dispatch({ type: 'VE_REDO', meta })
    expect(s.ed().sequenceData.sequence).toBe('AAAAGGGG')
    expect(shown(s.ed())).toEqual([])
    s.dispatch({ type: 'VE_REDO', meta })
    expect(shown(s.ed())).toEqual(['ecori'])
    expect(s.ed().sequenceData.sequence).toBe('AAAAGGGG')
  })

  it('a filter change NOT marked as the user\'s (seeding a window, a preview editor, the start-up restore) is no undo step', () => {
    const s = makeStore(src)
    s.dispatch({ type: 'FILTERED_RESTRICTION_ENZYMES_UPDATE', payload: [{ value: 'bsai', label: 'BsaI' }], meta })
    expect(s.ed().sequenceDataHistory.past).toHaveLength(0)
  })

  it('setting the same enzymes again is no undo step', () => {
    const s = makeStore(src)
    const set = [{ value: 'ecori', label: 'EcoRI' }]
    s.dispatch({ type: 'FILTERED_RESTRICTION_ENZYMES_UPDATE', payload: set, meta: { ...meta, seqEditorUndoable: true } as never })
    s.dispatch({ type: 'FILTERED_RESTRICTION_ENZYMES_UPDATE', payload: [...set], meta: { ...meta, seqEditorUndoable: true } as never })
    expect(s.ed().sequenceDataHistory.past).toHaveLength(1)
  })

  it('Ctrl+Z with nothing to undo changes nothing', () => {
    const s = makeStore(src)
    s.dispatch({ type: 'VE_UNDO', meta })
    expect(s.ed().sequenceData.sequence).toBe('AAAACCCC')
  })
})

describe('the app marks only the user\'s filter changes', () => {
  const ctl = readFileSync(resolve(root, 'src/enzymes/enzymeFilterController.ts'), 'utf8')
  it('applyFilter (every tick, untick, group switch, Clear all) sends seqEditorUndoable; the start-up restore passes false', () => {
    expect(ctl).toMatch(/filteredRestrictionEnzymesUpdate\(toApply, \{ editorName, seqEditorUndoable: undoable \}\)/)
    expect(ctl).toMatch(/applyFilter\(stored \?\? DEFAULT_FILTER\.map\(\(e\) => \(\{ \.\.\.e \}\)\), s, EDITOR_NAME, false\)/)
  })
  it('seeding a window and the preview editors do not', () => {
    const seed = ctl.slice(ctl.indexOf('export function seedFilterForEditor'), ctl.indexOf('// --- per-construct memory'))
    expect(seed).not.toMatch(/seqEditorUndoable/)
    const eph = ctl.slice(ctl.indexOf('export function applyFilterEphemeral'), ctl.indexOf('export function resetFilter'))
    expect(eph).not.toMatch(/seqEditorUndoable/)
  })
})
