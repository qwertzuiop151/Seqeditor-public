// A project rule for the name of an oligo: the planners (or the design of primers for a region) give every new oligo a name, a proposal; the field selects it where it is entered, so typing names the oligo
// at once, and Escape keeps the proposal. A name the user gave, or one that Number oligos took from the oligo list, is NOT selected (a click puts the caret there to change a character). The oligos are
// not put into rename mode on their own: they come as a set, named by Number oligos from the list on purpose, and only one field could hold the focus. The REAL field is mounted with react-dom on the DOM
// stand-in (workspace/headlessDomForComponentTests.ts); the stand-in has no text selection, so `select` is given here and writes down which field was selected.
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dom, everyNode, typeIntoField, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import PrimerNameField from './PrimerNameField'

const selected: ShimNode[] = []
Object.defineProperty(dom.Element.prototype, 'select', {
  configurable: true,
  writable: true,
  value(this: ShimNode) {
    selected.push(this)
  },
})
beforeEach(() => {
  selected.length = 0
})

const field = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === 'Oligo name')!
const enter = () => settled(() => void dom.fire(field(), 'focusin'))
// Enter and Escape leave the field with blur(); the stand-in's blur() sends no event, the browser's sends a focusout (which react-dom turns into onBlur, where the name is handed over), so it is sent here
const press = async (key: string) => {
  await settled(() => void dom.fire(field(), 'keydown', { key }))
  await settled(() => void dom.fire(field(), 'focusout'))
}

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (value: string, placeholder: string, onCommit: (name: string) => void = () => {}) => void mounted.push(await mount(<PrimerNameField value={value} placeholder={placeholder} onCommit={onCommit} />))

describe('the name of an oligo that still carries the name it was proposed', () => {
  it('is selected where the field is entered', async () => {
    await show('Primer 3', 'Primer 3')
    await enter()
    expect(selected).toEqual([field()])
  })

  it('is selected too where it is a name made from the construct and the region (the Design view of the PCR window)', async () => {
    await show('pUC19 120-980 fwd', 'pUC19 120-980 fwd')
    await enter()
    expect(selected).toEqual([field()])
  })

  it('is replaced by what is typed and handed over on Enter', async () => {
    const given: string[] = []
    await show('Primer 3', 'Primer 3', (n) => given.push(n))
    await enter()
    await typeIntoField(field(), 'insert_fwd')
    await press('Enter')
    expect(given).toEqual(['insert_fwd'])
  })

  it('is kept on Escape: nothing is handed over and the field shows the proposal again', async () => {
    const given: string[] = []
    await show('Primer 3', 'Primer 3', (n) => given.push(n))
    await enter()
    await typeIntoField(field(), 'insert_fwd')
    await press('Escape')
    expect(given).toEqual([])
    expect(field().value).toBe('Primer 3')
  })
})

describe('the name of an oligo that was named', () => {
  it('is not selected where the field is entered: a name given by the user, or taken from the list by Number oligos, is edited, not replaced', async () => {
    await show('insert_fwd', 'Primer 3')
    await enter()
    expect(selected).toEqual([])
  })
})
