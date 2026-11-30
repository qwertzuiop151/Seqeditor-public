// A project rule for the two creations whose name has no default: "New enzyme" (Enzymes dialog) and OVE's "New Feature" (right-click
// Create > New Feature, Ctrl+K). Rename mode there means the empty Name field holds the focus, so typing names the new thing at once.
// Measured in the running app (dev/whole-app-review/ui-prominence/designer/steps/designer-11-new-things-start-in-rename-mode-claude-md-62.mjs,
// 29.11.2026: focus in the Name field in both dialogs, also on prototype h before the #62 work); these guards keep the two sources
// that make it so.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('dialogs that create a named thing without a default name focus the Name field', () => {
  it('New enzyme: the Name field starts empty and takes the focus when the dialog opens', () => {
    const src = readFileSync(resolve(__dirname, 'NewEnzymeDialog.tsx'), 'utf8')
    expect(src).toContain("const [name, setName] = useState('')")
    expect(src).toMatch(/placeholder="Name \(e\.g\. EcoRI\)"[\s\S]{0,200}?autoFocus/)
  })

  it("OVE's New Feature: the dialog's Name field is autofocused and the new annotation carries no name", () => {
    const ove = readFileSync(resolve(__dirname, '../../vendor/ove/index.es.js'), 'utf8')
    expect(ove).toMatch(/autoFocus: true,\s+placeholder: "Untitled Annotation"/)
    // handleNewFeature hands the dialog only a range and a direction: no name to preselect
    const start = ove.indexOf('acc[`handleNew${key}`]')
    expect(start).toBeGreaterThan(0)
    const handler = ove.slice(start, start + 1400)
    expect(handler).toMatch(/showAddOrEditAnnotationDialog\(\{\s+type: key\.toLowerCase\(\),\s+annotation: __spreadProps\(__spreadValues\(\{\}, rangeToUse\), \{\s+forward: !\(selectionLayer2\.forward === false\)\s+\}\)/)
    expect(handler).not.toMatch(/name:/)
  })
})
