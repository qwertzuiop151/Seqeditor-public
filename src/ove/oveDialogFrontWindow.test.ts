// Drift guard for the OVE patch of issues #160/#161: OVE's showDialog found the dialog's window only
// through the keyboard focus. From our find bar or a right-click menu the focus is in no editor, and the
// New Feature dialog then opened in another construct's window too (the last opened) and checked the
// range against ITS length: "Range must fit within sequence" for 100001-100024 on the 155 943 bp genome.
// Measured with dev/harness/new-feature-dialog-wrong-window.mjs. The patch asks the app for the front window.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const bundle = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')
const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const workspace = readFileSync(resolve(root, 'src/workspace/Workspace.tsx'), 'utf8')

describe('an OVE dialog opens in the front window (issues #160/#161)', () => {
  it('the bundle falls back to the app\'s front window when no editor has the focus', () => {
    expect(bundle).toMatch(/function seqEditorEditorOfNextDialog\(props\) \{[\s\S]*?if \(!editorName && typeof window !== "undefined" && typeof window\.__seqEditorFrontEditorName === "function"\)/)
  })
  it('the OVE fork source carries it', () => {
    expect(patch).toMatch(/window\.__seqEditorFrontEditorName\(\)/)
  })
  it('the workspace installs the front window, sequence windows only', () => {
    expect(workspace).toMatch(/__seqEditorFrontEditorName = \(\) => frontEditorRef\.current/)
    expect(workspace).toMatch(/kind === 'sequence' \? focusedId : null/)
  })
})
