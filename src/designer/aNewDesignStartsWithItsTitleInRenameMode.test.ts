// A project rule for a new design (File > New design, the Designer module): the window opens with "Untitled design" selected in the title
// field, so typing names the design; Enter keeps the title, Escape returns to the one the field started with. A design read from a file
// keeps its name and gives the keyboard to the design instead.
//
// Source guards (the editor cannot be mounted in vitest's node environment); the live check is the hidden-window run of prototype i.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const editor = readFileSync(resolve(__dirname, 'DesignEditor.tsx'), 'utf8')
const workspace = readFileSync(resolve(__dirname, '../workspace/Workspace.tsx'), 'utf8')

describe('a new design starts with its title in rename mode', () => {
  it('the editor asks once on mount and then starts the rename on the title field; otherwise the root takes the keyboard', () => {
    expect(editor).toMatch(/if \(startsInRename\?\.\(\)\) startRename\(titleRef\.current\)\s*else rootRef\.current\?\.focus\(\)/)
    expect(editor).toMatch(/<input\s+ref=\{titleRef\}\s+className="field-bare design-title-field"/)
  })

  it('only File > New design marks the window; a design opened from a file does not', () => {
    // revised 29.11.2026: the new design is made by createNewDesign, which starts it with the setting "Annotate blocks" the app remembers (rememberedAnnotateBlocks.ts)
    expect(workspace).toContain("const newDesign = () => openDesignWindow(createNewDesign(), UNTITLED_DESIGN, true)")
    expect(workspace).toMatch(/openDesignWindow\(design, design\.title \|\| base \|\| file\.name\)/)
    expect(workspace).toMatch(/if \(isNew\) designsToName\.current\.add\(id\)/)
    // taken out on the first ask, so a remount of the same window does not start the rename again
    expect(workspace).toContain('startsInRename={() => designsToName.current.delete(d.id)}')
  })

  it('Escape discards the typing of this visit to the field (one coalesced step), Enter keeps it; both return the keyboard', () => {
    const keys = editor.slice(editor.indexOf('const onTitleKeyDown = '), editor.indexOf('const onKeyDown = '))
    expect(keys).toMatch(/if \(e\.key === 'Escape' && lastKey\.current === 'title'\) \{[^}]*setHist\(discardPresent\(histRef\.current!\)\)/s)
    expect(keys).toMatch(/rootRef\.current\?\.focus\(\)/)
    // the coalesced step starts fresh on every visit, which is what makes "the typing of this visit" one step
    expect(editor).toMatch(/onFocus=\{\(\) => \(lastKey\.current = null\)\}\s*onKeyDown=\{onTitleKeyDown\}/)
  })
})
