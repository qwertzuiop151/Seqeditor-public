// Why this test exists (review of the tests, layer D, finding clt2-06): what the junction lines ask of the embedded sequence view (Ctrl+C copies the whole oligo the host names, the N of the gap are drawn
// blank, a double-clicked bar is offered for a rename) was pinned by matching lines of the source of the view: removing e.preventDefault() from the copy (then the editor's own copy overwrites the
// whole-oligo text again) or changing the selector the blanking reads passed. The real EmbeddedSequenceView is mounted here with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts,
// imported first). Replaced is what needs OVE and its stylesheet: the editor and the store it reads (`Editor` is a stand-in that draws one row of text as OVE does, keeps its props, and its
// selection is the one the test sets), and the functions that write into that store. What the view does with a copy event, with the rows OVE drew and with a double-click is its own code.
import { mount } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renameOfferFor, withdrawRename } from '../../editor/renameOnlyAnnotation'
import EmbeddedSequenceView from '../../enzymes/EmbeddedSequenceView'

interface EditorProps {
  clickOverrides?: Record<string, unknown>
  doubleClickOverrides?: { featureDoubleClicked?: (a: { annotation?: { id?: string; name?: string; type?: string } }) => boolean }
}
const ove = vi.hoisted(() => ({ props: null as unknown, selection: { start: -1, end: -1 } }))
vi.mock('@teselagen/ove', () => ({
  // one row of text as OVE draws it: the letters of a chunk in a <text> of the row item of the sequence
  Editor: (props: unknown) => {
    ove.props = props
    return <div className="ve-row-item-sequence">{<text>{'ACGTNNNNNNACGT'}</text>}</div>
  },
  updateEditor: () => undefined,
}))
vi.mock('../../ove/store', () => ({ default: { dispatch: () => undefined } }))
vi.mock('../../ove/selectors', () => ({ getSlice: () => ({ selectionLayer: ove.selection }) }))
vi.mock('../../ove/actions', () => ({ oveActions: {}, releaseEditorState: () => undefined }))
vi.mock('../../enzymes/enzymeFilterController', () => ({ applyFilterEphemeral: () => undefined }))
vi.mock('../../editor/panels', () => ({ showSequenceMapOnly: () => undefined }))
vi.mock('../../seqview/oveTranslation', () => ({ applyPinnedCharWidth: () => undefined, resetTranslationsToDefault: () => undefined, setCharWidth: () => undefined }))
vi.mock('../../editor/featureVisibility', () => ({ hideSyntheticConstructSource: () => undefined }))

interface Node_ {
  tagName?: string
  nodeType: number
  nodeValue?: string
  childNodes: Node_[]
  attributes?: Record<string, string>
  firstChild: Node_ | null
  parentNode: Node_ | null
  dispatchEvent(ev: object): boolean
  addEventListener(type: string, listener: () => void, capture?: boolean): void
  querySelectorAll(selector: string): Node_[]
}
const dom = shim as { document: { body: Node_ }; Element: { prototype: Record<string, unknown> } }
const descendants = (n: Node_, out: Node_[] = []): Node_[] => {
  for (const c of n.childNodes) {
    out.push(c)
    descendants(c, out)
  }
  return out
}
// the one query the view makes of the rows OVE draws: the letters of the sequence rows
dom.Element.prototype.querySelectorAll = function (this: Node_, selector: string) {
  if (selector !== '.ve-row-item-sequence text') return []
  return descendants(this).filter((n) => n.tagName === 'TEXT' && (n.parentNode?.attributes?.class ?? '').split(' ').includes('ve-row-item-sequence'))
}
class QuietObserver {
  observe() {}
  disconnect() {}
}
beforeEach(() => {
  vi.stubGlobal('MutationObserver', QuietObserver)
  ove.selection = { start: -1, end: -1 }
})
afterEach(() => {
  vi.unstubAllGlobals()
  withdrawRename()
})

const sequenceData = { sequence: 'ACGTNNNNNNACGT', features: {}, primers: {} }
/** The box of the view: what the view's own div is in the stand-in DOM. */
const boxOf = () => dom.document.body.childNodes[0].firstChild!
const lettersOf = (): string[] => boxOf().querySelectorAll('.ve-row-item-sequence text').map((t) => t.firstChild?.nodeValue ?? '')
const copyEvent = () => {
  const set: [string, string][] = []
  return { ev: { type: 'copy', bubbles: true, cancelable: true, clipboardData: { setData: (type: string, text: string) => void set.push([type, text]) } }, set }
}

describe('the view and the copy of its host', () => {
  it('hands the clipboard the text the host names for the selection, keeps the editor from copying its own, and stops the event', async () => {
    const asked: { start: number; end: number }[] = []
    const m = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} copyOverride={(sel) => (asked.push(sel), 'THE WHOLE OLIGO')} />)
    try {
      ove.selection = { start: 3, end: 9 }
      // the copy is made on a letter of a row, inside the view: the editor's own handler of the copy lies on the way in, where the view's listener (capture phase, on its box) comes first
      const row = boxOf().firstChild!
      const reached: string[] = []
      row.addEventListener('copy', () => void reached.push('the editor of the row'), false)
      boxOf().parentNode!.addEventListener('copy', () => void reached.push('the page above the view'), false)
      const { ev, set } = copyEvent()
      const notPrevented = row.dispatchEvent(ev)
      expect(set).toEqual([['text/plain', 'THE WHOLE OLIGO']])
      expect(asked).toEqual([{ start: 3, end: 9 }])
      expect(notPrevented, 'the default copy of the editor is prevented').toBe(false)
      expect(reached, 'the event goes no further').toEqual([])
    } finally {
      await m.unmount()
    }
  })

  it('leaves the copy to the editor where the host has no text for the selection, where nothing is selected, and where the host asks for nothing', async () => {
    let answer: string | null = null
    const m = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} copyOverride={() => answer} />)
    try {
      // the host has no text for this selection
      ove.selection = { start: 3, end: 9 }
      const a = copyEvent()
      expect(boxOf().dispatchEvent(a.ev)).toBe(true)
      expect(a.set).toEqual([])
      // nothing is selected: the host is not even asked
      answer = 'NEVER ASKED'
      ove.selection = { start: -1, end: -1 }
      const b = copyEvent()
      expect(boxOf().dispatchEvent(b.ev)).toBe(true)
      expect(b.set).toEqual([])
    } finally {
      await m.unmount()
    }
    const plain = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} />)
    try {
      ove.selection = { start: 3, end: 9 }
      const c = copyEvent()
      expect(boxOf().dispatchEvent(c.ev)).toBe(true)
      expect(c.set).toEqual([])
    } finally {
      await plain.unmount()
    }
  })

  it('asks the host again at every copy, with the host function of the moment', async () => {
    const m = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} copyOverride={() => 'FIRST'} />)
    try {
      ove.selection = { start: 1, end: 2 }
      const first = copyEvent()
      boxOf().dispatchEvent(first.ev)
      await m.render(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} copyOverride={() => 'SECOND'} />)
      const second = copyEvent()
      boxOf().dispatchEvent(second.ev)
      expect([first.set[0][1], second.set[0][1]]).toEqual(['FIRST', 'SECOND'])
    } finally {
      await m.unmount()
    }
  })
})

describe('the view and the N of a gap', () => {
  it('draws the N as non-breaking spaces where the host asks for it, and keeps them where it does not', async () => {
    const blank = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} blankN />)
    try {
      // six non-breaking spaces (code 160): they keep their width, an ordinary space would collapse
      expect(lettersOf()).toEqual(['ACGT' + String.fromCharCode(160).repeat(6) + 'ACGT'])
    } finally {
      await blank.unmount()
    }
    const plain = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} />)
    try {
      expect(lettersOf()).toEqual(['ACGTNNNNNNACGT'])
    } finally {
      await plain.unmount()
    }
  })
})

describe('the view and the cut line', () => {
  const classOfBox = () => (boxOf().attributes?.class ?? '').split(' ')

  it('carries the class of the strong cut line only where the host asks for it', async () => {
    const strong = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} strongCuts />)
    try {
      expect(classOfBox()).toEqual(['enzsel-seqview', 'seqview-strong-cuts'])
    } finally {
      await strong.unmount()
    }
    const plain = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} />)
    try {
      expect(classOfBox()).toEqual(['enzsel-seqview'])
    } finally {
      await plain.unmount()
    }
  })
})

describe('the view and the double-click on a bar', () => {
  const featureDoubleClicked = () => (ove.props as EditorProps).doubleClickOverrides!.featureDoubleClicked!

  it('offers the rename of the bar the host answers for, and never takes the double-click over', async () => {
    const renamed: string[] = []
    const m = await mount(
      <EmbeddedSequenceView
        viewName="cc-test"
        sequenceData={sequenceData}
        enzymeNames={[]}
        renameFeature={(bar) => (bar.type === 'PCR_primer' ? (name) => void renamed.push(`${bar.id}:${name}`) : null)}
      />,
    )
    try {
      // a primer bar: OVE's own dialog finds the offer for that bar, and only for it
      const handled = featureDoubleClicked()({ annotation: { id: 'junction-0', name: 'oDC100', type: 'PCR_primer' } })
      expect(handled, 'false: OVE opens its own dialog').toBe(false)
      const offer = renameOfferFor({ id: 'junction-0', name: 'oDC100' })
      expect(offer).toBeDefined()
      offer!('oDC200')
      expect(renamed).toEqual(['junction-0:oDC200'])
      expect(renameOfferFor({ id: 'junction-1', name: 'oDC100' })).toBeUndefined()
      // a bar the host cannot rename withdraws the offer
      expect(featureDoubleClicked()({ annotation: { id: 'junction-2', name: 'SapI site', type: 'misc_feature' } })).toBe(false)
      expect(renameOfferFor({ id: 'junction-0', name: 'oDC100' })).toBeUndefined()
    } finally {
      await m.unmount()
    }
  })

  it('has no override of the double-click where the host offers no rename, and withdraws its offer when it goes', async () => {
    const plain = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} />)
    try {
      expect((ove.props as EditorProps).doubleClickOverrides).toBeUndefined()
    } finally {
      await plain.unmount()
    }
    const m = await mount(<EmbeddedSequenceView viewName="cc-test" sequenceData={sequenceData} enzymeNames={[]} renameFeature={() => () => undefined} />)
    featureDoubleClicked()({ annotation: { id: 'junction-0', name: 'oDC100', type: 'PCR_primer' } })
    expect(renameOfferFor({ id: 'junction-0', name: 'oDC100' })).toBeDefined()
    await m.unmount()
    expect(renameOfferFor({ id: 'junction-0', name: 'oDC100' })).toBeUndefined()
  })
})
