// Drift guard for the OVE patch of issue #162: OVE's updateEditor switched the cut-site layer OFF for
// every sequence over 20 000 bp (`sequenceData.size > 2e4`), on every update that carried sequence
// data. On the tobacco plastid genome (155 943 bp) the enzyme panel counted 79 BglII sites and our
// Circular/Linear maps drew them, while the Sequence Map drew none — measured in the packaged build
// with dev/harness/sequence-map-cutsite-count-genome.mjs (0 of 79 before, control pDC044 2 of 2).
// Two halves as for every OVE patch: the bundle in node_modules carries it AND the checked-in patch does.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const bundle = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')
const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')

describe('no size rule hides the cut sites (issue #162)', () => {
  it('the bundle no longer switches cutsites off for long sequences', () => {
    expect(bundle).not.toMatch(/sequenceData2\.size > 2e4/)
    expect(bundle).not.toMatch(/set\$2\(payload, "annotationVisibility\.cutsites", false\)/)
  })

  it('the OVE fork source no longer has the line', () => {
    expect(patch).not.toMatch(/^\s*set\$2\(payload, "annotationVisibility\.cutsites", false\);/m)
    expect(patch).toMatch(/issue #162/)
  })
})

describe('a cut on a row boundary is drawn (issue #162, second half)', () => {
  // OVE's getSnipForRow excluded a cut at row.start in every row, so a cut exactly on a row boundary
  // vanished: 78 of 79 BglII cuts on the plastid genome (cut 142 142 = 143 bp per row x 994).
  it('the bundle accepts a snip on the start edge (site runs on) and on the end edge (site ends there)', () => {
    expect(bundle).toMatch(/function getSnipForRow\([^)]*, site\)/)
    expect(bundle).toMatch(/const onStartEdge = snipPosition === row\.start/)
    expect(bundle).toMatch(/const onEndEdge = snipPosition === row\.end \+ 1/)
    // all four callers hand the cut site over
    expect((bundle.match(/key \+ "(?:downstream|upstream)",\s*annotation\s*\)/g) || []).length).toBe(4)
  })
  it('the OVE fork source carries it', () => {
    expect(patch).toMatch(/^\s*const onStartEdge = snipPosition === row\.start/m)
  })
})
