// Drift guard for the OVE patch of issue #148: OVE's cut-site selector scans only the enzymes the
// filter shows, not its whole universe. Two halves, as for every OVE patch here: the bundle in
// node_modules actually carries it (a checked-in patch node_modules never received is this
// project's standing footgun), and the patched function answers like `enzymesToScan`, the rule the
// Circular/Linear maps use, so both renderers scan the same set.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const bundle = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')
const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')

type Narrow = (all: Record<string, unknown>, filter: Array<{ value: string; isHidden?: boolean }> | undefined, isAnd?: boolean) => Record<string, unknown>

function patchedNarrow(): Narrow {
  const m = /function seqEditorNarrowEnzymesToFilter\([^]*?\n\}/.exec(bundle)
  if (!m) throw new Error('seqEditorNarrowEnzymesToFilter not in the OVE bundle')
  const special = { type2s: {}, single: {}, double: {}, triple: {} }
  return new Function('specialCutsiteFilterOptions', `${m[0]}; return seqEditorNarrowEnzymesToFilter;`)(special) as Narrow
}

describe('OVE cut-site selector scans only the filtered enzymes (issue #148)', () => {
  it('is in the bundle AND in the OVE fork source, and the selector uses it', () => {
    expect(bundle).toMatch(/const cutsitesSelector\$1 = createSelector\(\s*sequenceSelector,\s*circularSelector,\s*seqEditorNarrowedEnzymesSelector,/)
    expect(patch).toContain('seqEditorNarrowEnzymesToFilter')
  })

  it('narrows to plain names and keeps the universe where a filter needs it', () => {
    const narrow = patchedNarrow()
    const all = { EcoRI: 1, BglII: 2, BsaI: 3 }
    expect(Object.keys(narrow(all, [{ value: 'bglii' }]))).toEqual(['BglII'])
    expect(narrow(all, [{ value: 'bglii' }, { value: 'single' }])).toBe(all)
    expect(narrow(all, [{ value: 'type2s' }])).toBe(all)
    expect(narrow(all, [{ value: 'x__userCreatedGroup' }])).toBe(all)
    expect(narrow(all, [{ value: 'bglii' }], true)).toBe(all)
    expect(narrow(all, [])).toBe(all) // empty filter = OVE shows every enzyme
    expect(narrow(all, [{ value: 'ecori', isHidden: true }])).toBe(all) // only hidden entries = show all
    expect(narrow(all, [{ value: '__none_selected__' }])).toEqual({}) // the app's NONE sentinel
  })
})
