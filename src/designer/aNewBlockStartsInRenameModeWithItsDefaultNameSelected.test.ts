// A project rule for the Designer's blocks: "Add block" and every "+" handle create a block whose default name ("Block 3") is selected in
// the block, so typing names it at once; Enter keeps the default, Escape keeps the default, and neither leaves an empty undo step.
//
// The wiring lives in a component, and vitest runs `environment: 'node'` here, so the component half is a source guard (the pattern of
// boxNameCommit.test.ts); the live check drives the packaged build in a hidden window
// (dev/whole-app-review/ui-prominence/designer/steps/, prototype i).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createEmptyDesign, insertBox, renameBox } from './designModel'

const src = readFileSync(resolve(__dirname, 'DesignEditor.tsx'), 'utf8')

describe('a new block starts in rename mode', () => {
  it('the one insert path (Add block and every + handle) makes the new block the one being renamed', () => {
    const doInsert = src.slice(src.indexOf('const doInsert = '), src.indexOf('const doDelete = '))
    expect(doInsert).toMatch(/setSelectedId\(added\)/)
    expect(doInsert).toMatch(/setEditingId\(added\)/)
    // both buttons go through it
    expect(src).toMatch(/onClick=\{\(\) => doInsert\(design\.boxes\.length\)\}/)
    expect(src).toMatch(/<InsertHandle onClick=\{\(\) => doInsert\(0\)\}/)
    expect(src).toMatch(/<InsertHandle onClick=\{\(\) => doInsert\(i \+ 1\)\}/)
  })

  it('the block-name field opens through the shared rename start (focus, then the whole name selected)', () => {
    const field = src.slice(src.indexOf('function BoxNameInput('), src.indexOf('function InsertHandle('))
    expect(field).toMatch(/useEffect\(\(\) => startRename\(field\.current\), \[\]\)/)
    expect(src).toContain("import { startRename } from '../ui/startRename'")
  })

  it('Enter and Escape hand the keyboard back to the design, so Ctrl+Z and Delete reach it', () => {
    const field = src.slice(src.indexOf('function BoxNameInput('), src.indexOf('function InsertHandle('))
    expect(field).toMatch(/if \(e\.key === 'Enter'\) \{[^}]*blur\(\)[^}]*onKeyboardDone\(\)/s)
    expect(field).toMatch(/if \(e\.key === 'Escape'\) \{\s*settled\.current = true[^}]*onKeyboardDone\(\)/s)
    expect(src).toMatch(/onKeyboardDone=\{\(\) => rootRef\.current\?\.focus\(\)\}/)
  })

  it('Enter on the untouched default name is no rename: the same design comes back, so no empty undo step is recorded', () => {
    const d = insertBox(createEmptyDesign(), 1)
    const added = d.boxes[1]
    expect(added.name).toBe('Block 2')
    expect(renameBox(d, added.id, 'Block 2')).toBe(d)
    const renamed = renameBox(d, added.id, 'pUC ori')
    expect(renamed).not.toBe(d)
    expect(renamed.boxes[1].name).toBe('pUC ori')
  })
})
