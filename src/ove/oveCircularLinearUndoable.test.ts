// Drift guard for issue #211: the Circular / Linear switch in the status strip is gone; Properties (OVE's own select, `updateCircular`)
// is the one place to change the topology. OVE marked that change `batchUndoEnd`, which closes a batch whose start is the truncation of
// annotations across the origin; with none to truncate there was no start, the undo middleware skipped the entry, and Ctrl+Z did not
// bring the ring back (measured on pDC126f in the running app, dev/harness/ui-review-topology-switch-pdc126f.mjs). The bound action adds
// the editor name itself (addMetaToActionCreators), so a call without meta is safe. Read from the source; the editor cannot mount here.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('Circular / Linear in Properties is one undo step: %s', (_name, src) => {
  const fn = src.slice(src.indexOf('const updateCircular = '), src.indexOf('}), "updateCircular");'))

  it('with annotations across the origin: truncation opens the batch, the topology closes it', () => {
    expect(fn).toMatch(/updateSequenceData2\(truncateOriginSpanningAnnotations\(sequenceData2\), \{\s*batchUndoStart: true\s*\}\);\s*_updateCircular2\(isCircular, \{ batchUndoEnd: true \}\);\s*return;/)
  })

  it('without: the topology change carries no batch flag, so the middleware records it', () => {
    const tail = fn.slice(fn.lastIndexOf('return;')).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(tail).toMatch(/_updateCircular2\(isCircular\);/)
    expect(tail).not.toMatch(/batchUndoEnd/)
  })

  it('the middleware still skips the undo entry for an action marked batchUndoEnd (the reason for the patch)', () => {
    expect(src).toMatch(/!batchUndoEnd && !batchUndoMiddle && store2\.dispatch\(\{\s*type: "ADD_TO_UNDO_STACK"/)
  })

  it('bound actions add the editor name to a call without meta', () => {
    expect(src).toMatch(/metaActions\[actionName\] = function\(firstArg, additionalMeta\) \{\s*return actions2\[actionName\]\(firstArg, __spreadValues\(__spreadValues\(\{\}, meta\), additionalMeta \|\| \{\}\)\);/)
  })
})
