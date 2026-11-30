// startRename puts a just-created item's name field into rename mode: focus first, then the whole name selected.
import { describe, expect, it } from 'vitest'
import { startRename, type RenameField } from './startRename'

function fakeField(focused = false): RenameField & { calls: string[] } {
  const doc = { activeElement: null as unknown }
  const field = {
    calls: [] as string[],
    ownerDocument: doc,
    focus() {
      field.calls.push('focus')
      doc.activeElement = field
    },
    select() {
      field.calls.push(doc.activeElement === field ? 'select while focused' : 'select WITHOUT focus')
    },
  }
  if (focused) doc.activeElement = field
  return field
}

describe('startRename', () => {
  it('takes the focus before it selects the name, so typing replaces the selected name', () => {
    const f = fakeField()
    startRename(f)
    expect(f.calls).toEqual(['focus', 'select while focused'])
  })

  it('does not take the focus again when the field already holds it, and still selects', () => {
    const f = fakeField(true)
    startRename(f)
    expect(f.calls).toEqual(['select while focused'])
  })

  it('does nothing for a field that is not there', () => {
    expect(() => startRename(null)).not.toThrow()
    expect(() => startRename(undefined)).not.toThrow()
  })
})
