// Every embedded Sequence View has an editor state of its own, and it lives as long as the window it is mounted in (whole-app review
// 22.11.2026, findings app-root-util-ui-feedback-02 and -04, tools-misc-electron-main-scripts-16, enzymes-dialogs-and-panels-13).
//
// Real code: `hostedEditorName` (the name every embedded view gets) and `releaseEditorState` (what the Workspace calls when a window
// closes), over a redux store that treats OVE's two actions as OVE does: an update merges into the slice, VECTOR_EDITOR_CLEAR resets it
// to the empty default and keeps the key. The names the tool windows pass are the ones in their source.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('@teselagen/ove', () => ({
  actions: { vectorEditorClear: (payload: unknown, meta: unknown) => ({ type: 'VECTOR_EDITOR_CLEAR', payload, meta }) },
}))
vi.mock('../ove/store', async () => {
  const { legacy_createStore } = await import('redux')
  type State = { VectorEditor: Record<string, { sequenceData?: { sequence: string } }> }
  const reducer = (state: State = { VectorEditor: {} }, a: { type: string; payload?: unknown; meta?: { editorName?: string } }): State => {
    const ed = a.meta?.editorName
    if (!ed) return state
    if (a.type === 'UPDATE') return { VectorEditor: { ...state.VectorEditor, [ed]: { ...state.VectorEditor[ed], ...(a.payload as object) } } }
    if (a.type === 'VECTOR_EDITOR_CLEAR') return { VectorEditor: { ...state.VectorEditor, [ed]: {} } }
    return state
  }
  return { default: legacy_createStore(reducer as never) }
})

import store from '../ove/store'
import { releaseEditorState } from '../ove/actions'
import { hostedEditorName } from './embeddedViewHost'

const show = (editorName: string, sequence: string) => store.dispatch({ type: 'UPDATE', meta: { editorName }, payload: { sequenceData: { sequence } } } as never)
const shown = (editorName: string) => (store.getState() as { VectorEditor: Record<string, { sequenceData?: { sequence: string } }> }).VectorEditor[editorName]?.sequenceData?.sequence

// The names the tool windows hand to the view, read from their source so a renamed template fails here.
const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')
const templates: [string, string, (source: string) => string][] = [
  ['tools/linearmap/LinearMapView.tsx', '`${payload.editorName}-lmap`', (s) => `${s}-lmap`],
  ['tools/pcr/RegionPrimersView.tsx', '`${editorName}-pcrseq`', (s) => `${s}-pcrseq`],
  ['tools/pcr/RegionDesignView.tsx', '`${editorName}-pcrdesignseq`', (s) => `${s}-pcrdesignseq`],
  ['enzymes/SelectionSequenceView.tsx', '`${sourceEditorName}-enzsel`', (s) => `${s}-enzsel`],
]

beforeEach(() => {
  for (const name of Object.keys((store.getState() as { VectorEditor: object }).VectorEditor)) releaseEditorState(name)
})

describe('the editor name of an embedded view', () => {
  it('the tool windows still name their view after the source window (what this test replays)', () => {
    for (const [file, template] of templates) expect(src(file)).toContain(template)
  })

  it('begins with the window it is mounted in; outside a window it is the name given', () => {
    expect(hostedEditorName('doc-1-lmap', 'doc-7')).toBe('doc-7-doc-1-lmap')
    expect(hostedEditorName('cc-junction-0', 'doc-9')).toBe('doc-9-cc-junction-0')
    expect(hostedEditorName('doc-1-lmap', null)).toBe('doc-1-lmap')
  })

  it('is kept when the view sits in the window it reads from, and resolving twice changes nothing', () => {
    expect(hostedEditorName('doc-1-enzsel', 'doc-1')).toBe('doc-1-enzsel')
    expect(hostedEditorName(hostedEditorName('doc-1-lmap', 'doc-7'), 'doc-7')).toBe('doc-7-doc-1-lmap')
    // doc-1 is not a prefix of doc-12
    expect(hostedEditorName('doc-12-lmap', 'doc-1')).toBe('doc-1-doc-12-lmap')
  })

  it('consists of plain identifier characters (it is put into a CSS selector)', () => {
    for (const [, , name] of templates) expect(hostedEditorName(name('doc-3'), 'doc-41')).toMatch(/^[A-Za-z_][\w-]*$/)
  })
})

// The components cannot be mounted in a node test (they import OVE); that the name is resolved where it has to be is read from the source.
describe('where the name is resolved', () => {
  it('the Workspace tells every window which window it is', () => {
    expect(src('workspace/Workspace.tsx')).toContain('<EmbeddedViewHostContext.Provider value={d.id}>')
  })
  it('the embedded view names its editor with it', () => {
    const view = src('enzymes/EmbeddedSequenceView.tsx')
    expect(view).toContain('const viewName = useHostedEditorName(givenName)')
    expect(view).toContain('editorName={viewName}')
  })
  it('the PCR card, which writes a selection into its view by name, resolves the same name', () => {
    const card = src('tools/pcr/RegionSequenceCard.tsx')
    expect(card).toContain('const viewName = useHostedEditorName(givenName)')
    expect(card).toMatch(/setMapSelection\([^)]*viewName/)
  })
})

describe('two tool windows started from one construct', () => {
  for (const [file, , name] of templates) {
    it(`${file}: each window shows its own stretch, and closing one leaves the other`, () => {
      const a = hostedEditorName(name('doc-1'), 'doc-6')
      const b = hostedEditorName(name('doc-1'), 'doc-7')
      expect(a).not.toBe(b)
      show(a, 'AAAA')
      show(b, 'CCCC')
      expect(shown(a)).toBe('AAAA') // the second window did not overwrite the first
      releaseEditorState('doc-7') // the second tool window closes
      expect(shown(b)).toBeUndefined()
      expect(shown(a)).toBe('AAAA')
    })
  }
})

describe('closing the construct window', () => {
  it('control: the old names, derived from the source window, are cleared with it (this is what emptied the open tool windows)', () => {
    for (const [, , name] of templates) show(name('doc-1'), 'ACGT')
    releaseEditorState('doc-1')
    for (const [, , name] of templates) expect(shown(name('doc-1'))).toBeUndefined()
  })

  it('leaves the views of tool windows that are still open, and takes the views mounted in the closed window', () => {
    show('doc-1', 'GGGG')
    const inTools = templates.map(([, , name], i) => hostedEditorName(name('doc-1'), `doc-${20 + i}`))
    for (const n of inTools) show(n, 'ACGT')
    const dialog = hostedEditorName('doc-1-enzsel', 'doc-1') // "Enzymes cutting here" sits in the construct's own window
    show(dialog, 'TTTT')
    releaseEditorState('doc-1')
    for (const n of inTools) expect(shown(n)).toBe('ACGT')
    expect(shown('doc-1')).toBeUndefined()
    expect(shown(dialog)).toBeUndefined()
  })
})
