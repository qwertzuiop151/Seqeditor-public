// The Sequence Map tooltip of a window describes only annotations of ITS OWN map, and always the one under the cursor (whole-app review
// packet 3):
// - seqview-and-editor-08: every window's tooltip took any hovered `[data-id]` element in the app and looked the id up in its own
//   document, so a second window whose annotation shared the id (`sbd:<offset>`) showed its own, unrelated tooltip at the cursor.
// - seqview-and-editor-09: back on the shown annotation within 80 ms, the pending timer for the neighbour still fired and switched the
//   tooltip to the annotation the cursor had left.
// The real SequenceMapTooltip is mounted on the DOM stand-in; its document listener is called with hovered elements that answer
// `closest` like OVE's row view does (a feature `<g>` inside `.veEditor.<editorName>`).
import { mount, settled } from '../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctl = vi.hoisted(() => ({ editor: 'docA', shown: [] as (string | null)[] }))
vi.mock('../editor/editorNameContext', () => ({ useEditorName: () => ctl.editor }))
vi.mock('../ove/selectors', () => ({
  getSeqData: (ed: string) => ({
    features: {
      X: { id: 'X', name: `${ed} feature X`, start: 10, end: 50, type: 'CDS' },
      Y: { id: 'Y', name: `${ed} feature Y`, start: 60, end: 90, type: 'CDS' },
    },
    primers: {},
  }),
}))
vi.mock('../map/FeatureTooltip', () => ({
  default: ({ hover }: { hover: { ann: { name?: string } } | null }) => {
    ctl.shown.push(hover ? (hover.ann.name ?? '?') : null)
    return null
  },
}))

const { default: SequenceMapTooltip } = await import('./SequenceMapTooltip')

type L = { type: string; fn: (e: unknown) => void }
const dom = shim as { document: { _listeners: L[] } }
/** A feature `<g>` of OVE's row view with this id, inside the map of `editor`. */
const featureIn = (editor: string, id: string) => ({
  getAttribute: (k: string) => (k === 'data-id' ? id : null),
  classList: { contains: (c: string) => c === 'veRowViewFeature' },
  closest(sel: string) {
    if (sel.includes('veRowView')) return this
    if (sel.startsWith('.veEditor.')) return sel === `.veEditor.${editor}` ? {} : null
    return null
  },
})
const move = (target: unknown) =>
  settled(() => {
    for (const l of [...dom.document._listeners]) if (l.type === 'mousemove') l.fn({ target, clientX: 5, clientY: 5 })
  })
const wait = (ms: number) => settled(() => void vi.advanceTimersByTime(ms))
const last = () => ctl.shown[ctl.shown.length - 1]

beforeEach(() => {
  vi.useFakeTimers()
  ctl.shown = []
})
afterEach(() => vi.useRealTimers())

describe('Sequence Map tooltip', () => {
  it('ignores annotations of another window with the same id', async () => {
    ctl.editor = 'docB'
    const m = await mount(<SequenceMapTooltip />)
    for (let i = 0; i < 50; i++) await move(featureIn('docA', 'X')) // hovering window A's map
    await wait(200)
    expect(last()).toBeNull()
    expect(ctl.shown).toHaveLength(1) // the mount render only: 50 moves over another map cost this window no render
    await move(featureIn('docB', 'X')) // its own map: shown
    await wait(200)
    expect(last()).toBe('docB feature X')
    await m.unmount()
  })

  it('stays on the annotation under the cursor after a quick excursion to the neighbour', async () => {
    ctl.editor = 'docA'
    const m = await mount(<SequenceMapTooltip />)
    await move(featureIn('docA', 'X'))
    await wait(100)
    expect(last()).toBe('docA feature X')
    await move(featureIn('docA', 'Y'))
    await wait(30)
    await move(featureIn('docA', 'X'))
    await wait(200)
    expect(last()).toBe('docA feature X')
    await m.unmount()
  })
})
