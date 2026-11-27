// The Enzymes panel's status line belongs to the moment it was written: reopening the panel or switching it to another construct starts
// without it (whole-app review packet 3, enzymes-dialogs-and-panels-04/05: "All enzymes deselected." stayed beside "3 enzymes selected"
// on later opens and in other windows, because the panel stays mounted while closed and is not remounted per construct).
//
// The real EnzymePanel is mounted with react-dom on the DOM stand-in. Its OVE store side (store, selectors, filter controller, overlay)
// is replaced: node cannot load the OVE store, and what is tested is the panel's own state.
import { mount, settled } from '../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { describe, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from './localStorageMock'

const ctl = vi.hoisted(() => ({ editor: 'docA', filter: [{ value: 'EcoRI', label: 'EcoRI' }] as { value: string; label: string }[] }))
vi.mock('../ove/store', () => ({ default: {} }))
vi.mock('../ove/selectors', () => ({ getSeqData: () => ({ sequence: '', circular: false }) }))
vi.mock('../ove/useOveSelector', () => ({ useOveSelector: (read: () => unknown) => read() }))
vi.mock('../editor/editorNameContext', () => ({ useEditorName: () => ctl.editor }))
vi.mock('../workspace/Overlay', () => ({ default: ({ children }: { children: unknown }) => children }))
vi.mock('./enzymeFilterController', () => ({
  readFilter: () => ctl.filter,
  applyFilter: (next: { value: string; label: string }[]) => {
    ctl.filter = next
  },
  toggleSpecialGroup: () => {},
  addEnzymesToFilter: () => {},
  removeFilterEntry: () => {},
  refreshEnzymeUniverse: () => {},
}))

installLocalStorageMock()
const { default: EnzymePanel } = await import('./EnzymePanel')

type N = { tagName?: string; childNodes: N[]; textContent: string }
const dom = shim as { document: { body: N }; fire(t: unknown, type: string, props?: Record<string, unknown>): unknown }
const all = (n: N, out: N[] = []): N[] => {
  out.push(n)
  for (const c of n.childNodes ?? []) all(c, out)
  return out
}
const text = () => dom.document.body.textContent
const clearAll = () => all(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Clear all')!

describe('Enzymes panel status line', () => {
  it('is gone after closing and reopening, and for another construct', async () => {
    const m = await mount(<EnzymePanel open onClose={() => {}} />)
    await settled(() => void dom.fire(clearAll(), 'click', {}))
    expect(text()).toContain('All enzymes deselected.')
    // closed, enzymes ticked some other way, reopened
    await m.render(<EnzymePanel open={false} onClose={() => {}} />)
    ctl.filter = [{ value: 'BamHI', label: 'BamHI' }]
    await m.render(<EnzymePanel open onClose={() => {}} />)
    expect(text()).not.toContain('All enzymes deselected.')
    // the same panel instance now shown for another construct
    await settled(() => void dom.fire(clearAll(), 'click', {}))
    expect(text()).toContain('All enzymes deselected.')
    ctl.editor = 'docB'
    ctl.filter = [{ value: 'BamHI', label: 'BamHI' }]
    await m.render(<EnzymePanel open onClose={() => {}} title="docB" />)
    expect(text()).not.toContain('All enzymes deselected.')
    await m.unmount()
  })
})
