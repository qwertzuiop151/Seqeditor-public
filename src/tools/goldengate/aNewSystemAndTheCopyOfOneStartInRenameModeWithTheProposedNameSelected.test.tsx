// A project rule: what is newly made and carries a name starts in rename mode, the proposed name selected and typing replacing it. In the Golden Gate window that is a NEW system and the COPY of one
// (neither is stored yet, so the editor is told `existing` is false); the settings of a stored system open as they did, the caret in the name and nothing selected. Enter takes the name, Escape puts the
// proposal back, and both end the rename without taking the focus out of the field (#20). The REAL editor is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts); the stand-in
// has no text selection, so `select` and `setSelectionRange` are given here and write down what was selected, and whether the field held the focus when it was (selecting a field that does not hold the focus
// highlights it while the typing goes elsewhere: ui/startRename.ts).
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dom, everyNode, typeIntoField, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import SystemEditor from './SystemEditor'
import { GOLDEN_GATE_SYSTEM, GREENGATE_SYSTEM, copyOfSystem, newSystemDraft, type OverhangSystem } from './overhangSystems'

const selections: Array<{ field: ShimNode; focused: boolean }> = []
const carets: Array<{ field: ShimNode; at: [number, number] }> = []
Object.defineProperty(dom.Element.prototype, 'select', {
  configurable: true,
  writable: true,
  value(this: ShimNode) {
    selections.push({ field: this, focused: (document.activeElement as unknown) === this })
  },
})
Object.defineProperty(dom.Element.prototype, 'setSelectionRange', {
  configurable: true,
  writable: true,
  value(this: ShimNode, from: number, to: number) {
    carets.push({ field: this, at: [from, to] })
  },
})
beforeEach(() => {
  selections.length = 0
  carets.length = 0
})

const nameField = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === 'System name')!
const pressOn = (field: ShimNode, key: string) => settled(() => void dom.fire(field, 'keydown', { key }))

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const open = async (draft: OverhangSystem, existing: boolean) => {
  const noop = () => {}
  mounted.push(await mount(<SystemEditor draft={draft} existing={existing} records={undefined} edited={false} onSave={noop} onCancel={noop} onDuplicate={noop} onDelete={noop} />))
}

describe('the editor of a new system', () => {
  it('opens with the proposed name in the name field, the field holding the focus, and that name selected', async () => {
    await open(newSystemDraft([GREENGATE_SYSTEM, GOLDEN_GATE_SYSTEM], 'BsaI'), false)
    const field = nameField()
    expect(field.value).toBe('System 1')
    expect(document.activeElement as unknown).toBe(field)
    expect(selections).toEqual([{ field, focused: true }])
  })

  it('takes what is typed in place of the proposal, as a replacement and not an addition: the field is the typed text and nothing else', async () => {
    await open(newSystemDraft([], 'BsaI'), false)
    await typeIntoField(nameField(), 'MoClo Plant')
    expect(nameField().value).toBe('MoClo Plant')
  })

  it('keeps the typed name on Enter, ends the selection at the end of the name and leaves the focus in the field', async () => {
    await open(newSystemDraft([], 'BsaI'), false)
    await typeIntoField(nameField(), 'MoClo Plant')
    carets.length = 0
    await pressOn(nameField(), 'Enter')
    expect(nameField().value).toBe('MoClo Plant')
    expect(carets).toEqual([{ field: nameField(), at: [11, 11] }])
    expect(document.activeElement as unknown).toBe(nameField())
  })

  it('takes the proposal back on Enter where the name was emptied: a system has a name', async () => {
    await open(newSystemDraft([], 'BsaI'), false)
    await typeIntoField(nameField(), '   ')
    await pressOn(nameField(), 'Enter')
    expect(nameField().value).toBe('System 1')
    expect(document.activeElement as unknown).toBe(nameField())
  })

  it('puts the proposal back on Escape, whatever was typed, and leaves the focus in the field', async () => {
    await open(newSystemDraft([], 'BsaI'), false)
    await typeIntoField(nameField(), 'MoClo Plant')
    await pressOn(nameField(), 'Escape')
    expect(nameField().value).toBe('System 1')
    expect(carets.at(-1)).toEqual({ field: nameField(), at: [8, 8] })
    expect(document.activeElement as unknown).toBe(nameField())
  })

  it('does not select the name again when the field is entered later: only the start of the editor is a rename', async () => {
    await open(newSystemDraft([], 'BsaI'), false)
    await pressOn(nameField(), 'Enter')
    selections.length = 0
    await settled(() => void dom.fire(nameField(), 'focusin'))
    expect(selections).toEqual([])
  })
})

describe('the editor of the copy of a system', () => {
  it('opens on "<name> (copy)" in rename mode, as a new system does', async () => {
    await open(copyOfSystem(GREENGATE_SYSTEM), false)
    const field = nameField()
    expect(field.value).toBe('GreenGate (copy)')
    expect(document.activeElement as unknown).toBe(field)
    expect(selections).toEqual([{ field, focused: true }])
  })
})

describe('the settings of a stored system', () => {
  it('open with the focus in the name field and nothing selected: they are not a creation', async () => {
    await open({ ...GREENGATE_SYSTEM }, true)
    expect(nameField().value).toBe('GreenGate')
    expect(document.activeElement as unknown).toBe(nameField())
    expect(selections).toEqual([])
  })

  it('give the name back as it was when the editor opened on Escape, and keep a typed name on Enter', async () => {
    await open({ ...GREENGATE_SYSTEM }, true)
    await typeIntoField(nameField(), 'GreenGate 2')
    await pressOn(nameField(), 'Enter')
    expect(nameField().value).toBe('GreenGate 2')
    await pressOn(nameField(), 'Escape')
    expect(nameField().value).toBe('GreenGate')
  })
})
