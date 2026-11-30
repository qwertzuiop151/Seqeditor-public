// Ctrl+Z and Ctrl+Y belong to a field that takes TEXT (the Designer's rule since 22.11.2026). A checkbox is focused by a click too but takes no text: after a click on "Annotate block" the key is the window's and
// undoes the click (found by the packaged-build check of the switch, 29.11.2026). The predicate stands on a fake element class: no DOM is loaded in a node test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isEditableTarget, isTextEntryTarget } from './dom'

class FakeElement {
  tagName: string
  type: string
  isContentEditable: boolean
  constructor(tagName: string, type = '', isContentEditable = false) {
    this.tagName = tagName
    this.type = type
    this.isContentEditable = isContentEditable
  }
}

describe('isTextEntryTarget', () => {
  beforeEach(() => vi.stubGlobal('HTMLElement', FakeElement))
  afterEach(() => vi.unstubAllGlobals())
  const el = (tag: string, type = '', editable = false) => new FakeElement(tag, type, editable) as unknown as EventTarget

  it('is true for the fields that take text: a text input, a number input, a textarea, a select, a contentEditable', () => {
    expect(isTextEntryTarget(el('INPUT', 'text'))).toBe(true)
    expect(isTextEntryTarget(el('INPUT', 'number'))).toBe(true)
    expect(isTextEntryTarget(el('INPUT', ''))).toBe(true)
    expect(isTextEntryTarget(el('TEXTAREA'))).toBe(true)
    expect(isTextEntryTarget(el('SELECT'))).toBe(true)
    expect(isTextEntryTarget(el('DIV', '', true))).toBe(true)
  })

  it('is false for a checkbox, a radio button, a colour or range input and a button input, which a click focuses and which take no text', () => {
    for (const type of ['checkbox', 'radio', 'color', 'range', 'button', 'submit']) expect(isTextEntryTarget(el('INPUT', type))).toBe(false)
  })

  it('is false for what is no field at all, and for nothing', () => {
    expect(isTextEntryTarget(el('DIV'))).toBe(false)
    expect(isTextEntryTarget(el('BUTTON'))).toBe(false)
    expect(isTextEntryTarget(null)).toBe(false)
  })

  it('is a refinement of isEditableTarget: where the older predicate says no, this one does too', () => {
    for (const e of [el('DIV'), el('BUTTON'), null]) expect(isEditableTarget(e) || !isTextEntryTarget(e)).toBe(true)
  })
})
