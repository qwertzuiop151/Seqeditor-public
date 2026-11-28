// After Escape closed the enzyme list, typing in the still focused field opens it again, and Enter never picks an enzyme from a list
// that is not shown (whole-app review packet 3, enzymes-dialogs-and-panels-02/03: in single mode Escape, "Bs", Enter replaced the chosen
// SapI with BsaI, which had never been offered on screen).
//
// The real EnzymeCombobox is mounted with react-dom on the DOM stand-in (headlessDomForComponentTests.ts has to be imported first).
// The stand-in's document has no `oninput`; react-dom then decides at load that the input event is unsupported and never turns typing
// into onChange. Importing workspace/headlessDomDeclaresTheInputEvent.ts before react-dom loads declares it and gives the browser's behaviour.
import '../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import EnzymeCombobox, { type EnzymeOption } from './EnzymeCombobox'
import { dom, everyNode, typeIntoField } from '../workspace/headlessDomNodesForComponentTests'

const input = () => everyNode(dom.document.body).find((n) => n.tagName === 'INPUT')!
const listShown = () => everyNode(dom.document.body).some((n) => n.attributes?.role === 'listbox')

const OPTIONS: EnzymeOption[] = [
  { name: 'BsaI', site: 'GGTCTC' },
  { name: 'BsmBI', site: 'CGTCTC' },
  { name: 'BbsI', site: 'GAAGAC' },
  { name: 'SapI', site: 'GCTCTTC' },
]
let value: string[] = []
function Host() {
  const [v, setV] = useState<string[]>(['SapI'])
  value = v
  return <EnzymeCombobox options={OPTIONS} value={v} onChange={setV} single listId="t-list" ariaLabel="Enzyme" />
}

function type(text: string) {
  return typeIntoField(input(), text)
}
const key = (k: string) => settled(() => void dom.fire(input(), 'keydown', { key: k }))

describe('EnzymeCombobox after Escape', () => {
  it('typing reopens the list, and Enter only picks what is shown', async () => {
    const m = await mount(<Host />)
    await settled(() => void dom.fire(input(), 'focusin', {}))
    expect(listShown()).toBe(true)
    await key('Escape')
    expect(listShown()).toBe(false)
    // Enter while the list is closed picks nothing
    await key('Enter')
    expect(value).toEqual(['SapI'])
    // typing in the focused field shows the list again, and Enter picks its first row
    await type('Bs')
    expect(listShown()).toBe(true)
    await key('Enter')
    expect(value).toEqual(['BsaI'])
    await m.unmount()
  })
})
