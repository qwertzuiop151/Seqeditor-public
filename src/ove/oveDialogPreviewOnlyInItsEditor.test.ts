// Drift guard for issue #210 (maps in the background sometimes jump to the start at random when, in another map in the foreground, a
// feature is named), reworked for issue #233 (an annotation dialog in each of two construct windows at the same time).
// #210: OVE kept the values of the annotation dialog in ONE global form, and every editor's mapStateToProps turns those values into a preview
// selection (`annotationToAdd` -> `selectionLayer`), which its row view scrolls to. hideDialog forgot the dialog's editor before the form was
// destroyed; while no editor was named, EVERY editor previewed, so a genome behind the front plasmid jumped to the renamed feature's position
// (measured in the running app: row view 90936 px -> 4630 px, the plasmid feature at bp 4153;
// dev/harness/background-map-keeps-scroll-when-front-feature-renamed.mjs).
// #233: every editor has its own dialog (`dialogHolder.byEditor[editorName]`) and its own form (`<form>--<editor>`). An editor previews only for
// the dialog it has open itself and reads the values from the form of THAT dialog; hideDialog clears the slot of the editor BEFORE the form is
// destroyed, so after it no editor previews. The connected editor cannot be mounted here: read from source.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('the annotation dialog previews only in its own editor: %s', (_name, src) => {
  const at = src.indexOf('const dialogOfThisEditor = ')
  const block = src.slice(at, src.indexOf('const toReturn', at))

  it('an editor takes the form values only when ITS slot holds an annotation dialog of that kind, and from the form named after the editor', () => {
    expect(at).toBeGreaterThan(0)
    expect(block).toMatch(/const dialogOfThisEditor = dialogHolder\.byEditor\[editorName\];/)
    expect(block).toMatch(/if \(!dialogOfThisEditor \|\| dialogOfThisEditor\.dialogType !== n2\) return;/)
    expect(block).toMatch(/const formName = seqEditorAnnotationDialogFormName\(n2, editorName\);/)
    expect(block).toMatch(/getFormValues\(formName\)\(state2\)/)
  })

  it('the old reads are gone: the global form, and the guard that let every editor preview while no dialog editor was named', () => {
    expect(block).not.toMatch(/getFormValues\(n2\)/)
    expect(block).not.toMatch(/dialogHolder\.editorName/)
    expect(src).not.toMatch(/if \(dialogHolder\.editorName\) \{\s*annotationToAdd = dialogHolder\.editorName === editorName/)
  })

  it('the gap the patch covers still exists: the form outlives hideDialog, which clears the slot of the editor first (if OVE changes that, revisit)', () => {
    const hide = src.slice(src.indexOf('function hideDialog('), src.indexOf('__name(hideDialog'))
    expect(hide).toMatch(/delete slot\.dialogType;/)
    expect(hide.indexOf('delete slot.dialogType;')).toBeLessThan(hide.indexOf('rerender()'))
  })
})
