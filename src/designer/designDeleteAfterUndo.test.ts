// Delete after undoing an insertion acts on nothing and keeps the redo stack (review finding search-reads-designer-03).
// The component cannot be mounted in vitest's node environment, so the history half runs the real model and the
// wiring half reads the source (the pattern of designEditorUndoKeyInNameFieldAndNoEmptyEdit.test.ts).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./DesignEditor.tsx', import.meta.url), 'utf8')

describe('Designer: Delete follows undo', () => {
  it('the Delete key acts on the DERIVED selection, which an undo empties', () => {
    const handler = src.slice(src.indexOf('const onKeyDown = (e: React.KeyboardEvent)'))
    expect(handler).toMatch(/\(e\.key === 'Delete' \|\| e\.key === 'Backspace'\) && selected && /)
    expect(handler).toContain('void doDelete(selected.id)')
    expect(handler).not.toMatch(/&& selectedId && !isEditableTarget/)
  })

  it('doDelete returns before the confirmation when the block is not in the current design', () => {
    const body = src.slice(src.indexOf('const doDelete = async'), src.indexOf('const ok = await confirm({'))
    expect(body).toMatch(/if \(!box\) return/)
  })
})
