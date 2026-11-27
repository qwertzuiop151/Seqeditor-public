// Drift guard for issue #210 (maps in the background sometimes jump to the start at random when, in another map in the foreground, a
// feature is named): OVE keeps the values of the annotation dialog in ONE global form, and every editor's mapStateToProps turns those
// values into a preview selection (`annotationToAdd` -> `selectionLayer`), which its row view scrolls to. hideDialog forgets the dialog's
// editor before the form is destroyed; while no editor was named, EVERY editor previewed, so a genome behind the front plasmid jumped to
// the renamed feature's position (measured in the running app: row view 90936 px -> 4630 px, the plasmid feature at bp 4153;
// dev/harness/background-map-keeps-scroll-when-front-feature-renamed.mjs). The connected editor cannot be mounted here: read from source.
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
  const at = src.indexOf('["AddOrEditFeatureDialog", "filteredFeatures", "features"]')
  const block = src.slice(at, src.indexOf('const toReturn', at))

  it('an editor takes the form values only when the dialog names THAT editor', () => {
    expect(at).toBeGreaterThan(0)
    expect(block).toMatch(/annotationToAdd = dialogHolder\.editorName && dialogHolder\.editorName === editorName \? annotationToAdd : void 0;/)
  })

  it('the old guard, which let every editor preview while no dialog editor was named, is gone', () => {
    expect(block).not.toMatch(/if \(dialogHolder\.editorName\) \{\s*annotationToAdd = dialogHolder\.editorName === editorName/)
  })

  it('the gap the patch covers still exists: hideDialog forgets the editor (if OVE changes that, revisit)', () => {
    const hide = src.slice(src.indexOf('function hideDialog()'), src.indexOf('__name(hideDialog'))
    expect(hide).toMatch(/delete dialogHolder\.editorName;/)
  })
})
