// The picker of the avoid list (AvoidSitesPicker.tsx), which the Codon window, the Silent mutations window and the Random sequence window all use for their lists of sites (review finding cst-13: no
// test imported it, its only check was a gate that ran Electron against a dev server and had gone stale). The REAL picker is mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts), the enzyme list it reads is the app's own, and the tests do what a user does: type, press Add or Enter, click a suggestion, remove a chip.
import { vi } from 'vitest'
// the stand-in's document has no `oninput`, so react-dom would decide at load that the input event is unsupported; it is declared before react-dom loads
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const s = await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')
  ;(s.document as { oninput?: null }).oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, describe, expect, it } from 'vitest'
import { useState, type ComponentProps } from 'react'
import AvoidSitesPicker from './AvoidSitesPicker'
import type { AvoidMotif } from './avoidMotifs'

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  value?: string
  type?: string
}
const dom = shim as { document: { body: ShimNode }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
const everyNode = (n: ShimNode = dom.document.body, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const field = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.placeholder === 'Enzyme name or DNA motif')!
const button = (text: string) => everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent === text)!
const chipButton = (label: string) => everyNode().find((n) => n.tagName === 'BUTTON' && n.attributes?.['aria-label'] === label)!
/** The names on the chips (the <strong> of each chip). */
const chipNames = () => everyNode().filter((n) => n.tagName === 'STRONG').map((n) => n.textContent)
/** The rows of the list of suggestions: name, the "+n" of the isoschizomers it stands for (with its tooltip), and the recognition site (a row holds the kit hint of the enzyme between them where it has one). */
const suggestions = () =>
  everyNode()
    .filter((n) => n.tagName === 'BUTTON' && (n.attributes?.class ?? '').includes('enzyme-panel__listrow'))
    .map((row) => {
      const spans = row.childNodes.filter((c) => c.tagName === 'SPAN')
      const others = spans.find((c) => (c.attributes?.title ?? '').startsWith('Isoschizomers:'))
      return { name: spans[0].textContent, site: spans[spans.length - 1].textContent, more: others?.textContent ?? '', moreTitle: others?.attributes?.title }
    })
const emptyLine = () => everyNode().find((n) => (n.attributes?.class ?? '') === 'enzyme-panel__empty')?.textContent
const type = async (text: string) => {
  const f = field()
  f.type = 'text' // a browser's input has a type; the stand-in's has none until it is given one, and react-dom reads it
  f.value = text
  await settled(() => void dom.fire(f, 'input', {}))
}
const click = (n: ShimNode) => settled(() => void dom.fire(n, 'click'))

let list: AvoidMotif[] = []
function Host(props: Omit<ComponentProps<typeof AvoidSitesPicker>, 'value' | 'onChange'>) {
  const [value, setValue] = useState<AvoidMotif[]>([])
  list = value
  return <AvoidSitesPicker {...props} value={value} onChange={setValue} />
}
const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
  list = []
})
const show = async (props: Omit<ComponentProps<typeof AvoidSitesPicker>, 'value' | 'onChange'> = {}) => void mounted.push(await mount(<Host {...props} />))

const ECORI = { motif: 'GAATTC', label: 'EcoRI', fromEnzyme: true }
const BAMHI = { motif: 'GGATCC', label: 'BamHI', fromEnzyme: true }

describe('what is typed becomes one chip', () => {
  it('an enzyme name, whatever its case: a chip named as the database names it, with its recognition site; the field is emptied', async () => {
    await show()
    await type('ecori')
    await click(button('Add'))
    expect(list).toEqual([ECORI])
    expect(chipNames()).toEqual(['EcoRI'])
    expect(everyNode().some((n) => n.tagName === 'SPAN' && n.textContent === 'GAATTC')).toBe(true)
    expect(field().value).toBe('')
  })

  it('Enter adds as the Add button does, and the Add button is off while the field is empty', async () => {
    await show()
    expect(button('Add').attributes && 'disabled' in button('Add').attributes!).toBe(true)
    await type('BamHI')
    expect('disabled' in (button('Add').attributes ?? {})).toBe(false)
    await settled(() => void dom.fire(field(), 'keydown', { key: 'Enter' }))
    expect(list).toEqual([BAMHI])
  })

  it('a DNA motif (IUPAC letters, four specific bases at least): a chip of the motif in upper case, with no site beside it', async () => {
    await show()
    await type('ggwcc')
    await click(button('Add'))
    expect(list).toEqual([{ motif: 'GGWCC', label: 'GGWCC', fromEnzyme: false }])
    expect(chipNames()).toEqual(['GGWCC'])
  })

  it('what is neither a name nor a motif is refused with the condition that was checked, and the list is as it was', async () => {
    await show()
    await type('Bsa')
    await click(button('Add'))
    expect(list).toEqual([])
    expect(everyNode().some((n) => n.textContent === '"Bsa" is not an enzyme name or an IUPAC motif (min. 4 unambiguous bases).')).toBe(true)
    await type('Bsa ')
    expect(everyNode().some((n) => n.textContent.includes('is not an enzyme name'))).toBe(false) // typing on takes the message away
  })

  it('the same site twice is one chip', async () => {
    await show()
    for (const token of ['EcoRI', 'GAATTC', 'EcoRI']) {
      await type(token)
      await click(button('Add'))
    }
    expect(list).toEqual([ECORI])
  })
})

describe('the chips', () => {
  it('a chip goes by its cross, the others stay; Clear empties the list', async () => {
    await show()
    for (const token of ['EcoRI', 'BamHI']) {
      await type(token)
      await click(button('Add'))
    }
    expect(list).toEqual([ECORI, BAMHI])
    await click(chipButton('Remove EcoRI'))
    expect(list).toEqual([BAMHI])
    await type('EcoRI')
    await click(button('Add'))
    await click(button('Clear'))
    expect(list).toEqual([])
    expect(chipNames()).toEqual([])
  })
})

describe('the suggestions', () => {
  const focus = () => settled(() => void dom.fire(field(), 'focusin'))

  it('are the enzymes the window offers when it gives a set (sorted by name, with their sites), a click on one adds it, and a name outside the set still resolves when typed', async () => {
    await show({ onlyNames: new Set(['ecori', 'bamhi']) })
    expect(suggestions()).toEqual([]) // the list exists while the field is focused only
    await focus()
    expect(suggestions()).toEqual([
      { name: 'BamHI', site: 'GGATCC', more: '', moreTitle: undefined },
      { name: 'EcoRI', site: 'GAATTC', more: '', moreTitle: undefined },
    ])
    await settled(() => void dom.fire(everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent.startsWith('EcoRI'))!, 'mousedown'))
    expect(list).toEqual([ECORI])
    await type('HindIII')
    await click(button('Add'))
    expect(list.map((m) => m.label)).toEqual(['EcoRI', 'HindIII'])
  })

  it('narrow with what is typed, by name or by site', async () => {
    await show({ onlyNames: new Set(['ecori', 'bamhi', 'hindiii']) })
    await focus()
    await type('gaat')
    expect(suggestions().map((s) => s.name)).toEqual(['EcoRI']) // the site GAATTC
    await type('hind')
    expect(suggestions().map((s) => s.name)).toEqual(['HindIII'])
  })

  it('an enzyme that stands for others says how many ("+1") and names them in its tooltip', async () => {
    await show({ onlyNames: new Set(['bamhi']), groupMembers: new Map([['BamHI', ['BamHI', 'Bsp143I']]]) })
    await focus()
    expect(suggestions()).toEqual([{ name: 'BamHI', site: 'GGATCC', more: '+1', moreTitle: 'Isoschizomers: Bsp143I' }])
  })

  it('where the set is empty the list says why, and where nothing matches what is typed it says so', async () => {
    await show({ onlyNames: new Set(), emptyNote: 'No recognition site of a listed enzyme in the selection.' })
    await focus()
    expect(suggestions()).toEqual([])
    expect(emptyLine()).toBe('No recognition site of a listed enzyme in the selection.')
    await type('zzz')
    expect(emptyLine()).toBe('No enzyme matches “zzz”.')
  })
})
