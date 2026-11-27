// Issue #126 — the pure half of the `.sbd` save path. The byte-level round trip lives in
// `dev/sbd-re/save-path-roundtrip.mjs` (a real corpus file, both saves, exit-coded);
// what is pinned here is what that run cannot show: the rules, stated once each.
import { describe, it, expect } from 'vitest'
import { diffStateOf, sbdStateFrom, suggestedSbdName, isSbdPath } from './sbdSave'
import { IMPLEMENTED_OPS, changedNoteKeys, diffSbdOps, describeOp } from './sbdDiffOps'

const anno = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: 'misc_feature',
  start: 10,
  end: 20,
  forward: true,
  ...over,
})

describe('diffStateOf reads BOTH buckets', () => {
  it('sees primers, which a .sbd stores as ordinary records', () => {
    // The reader routes a primer-typed record into `.primers`, so a diff reading `.features` alone
    // is blind to every primer in the file — and this app writes primers constantly.
    const state = diffStateOf({
      sequence: 'ACGT',
      features: { a: anno('a') },
      primers: { p: anno('p', { type: 'primer_bind' }) },
    })
    expect(state.features.map((f) => f.id).sort()).toEqual(['a', 'p'])
    expect(state.features.find((f) => f.id === 'p')?.bucket).toBe('primer')
  })

  it('accepts either bucket shape — OVE keys by id, the parser hands back arrays', () => {
    const asArray = diffStateOf({ sequence: 'ACGT', features: [anno('a')], primers: [] })
    const asObject = diffStateOf({ sequence: 'ACGT', features: { a: anno('a') }, primers: {} })
    expect(asArray).toEqual(asObject)
  })

  it('reads the direction from `forward` OR `strand`, defaulting to forward', () => {
    // Both fields are in use; reading only one is what made the primer dedupe guard compare
    // `undefined` against 1 on every reopened primer (issue #111).
    expect(diffStateOf({ features: [anno('a', { forward: false })] }).features[0].forward).toBe(false)
    expect(diffStateOf({ features: [anno('a', { forward: undefined, strand: -1 })] }).features[0].forward).toBe(false)
    expect(diffStateOf({ features: [anno('a', { forward: undefined, strand: 1 })] }).features[0].forward).toBe(true)
    expect(diffStateOf({ features: [anno('a', { forward: undefined })] }).features[0].forward).toBe(true)
  })

  // A colour is view state and a `.sbd` save writes only the information (22.11.2026): the colour is not in the diff state.
  it('carries qualifiers, so a qualifier change can be SEEN; the colour is left out', () => {
    const f = diffStateOf({ features: [anno('a', { color: '#ff0000', notes: { note: ['x'] } })] }).features[0]
    expect(f).not.toHaveProperty('color')
    expect(f.notes).toEqual({ note: ['x'] })
  })
})

describe('sbdStateFrom', () => {
  it('is null for a document that did not come from a .sbd — the save path asks, never guesses', () => {
    expect(sbdStateFrom({ sequence: 'ACGT', features: [] })).toBeNull()
    expect(sbdStateFrom({ sequence: 'ACGT', originalBytes: new Uint8Array(0) })).toBeNull()
  })

  it('takes the template bytes and the baseline together', () => {
    const state = sbdStateFrom({ sequence: 'ACGT', originalBytes: new Uint8Array([1, 2, 3]), features: [anno('a')] })
    expect(state?.bytes.length).toBe(3)
    expect(state?.baseline.features).toHaveLength(1)
    // No slot map on the first save: the ids are still true offsets into these very bytes.
    expect(state?.slotById).toBeUndefined()
  })
})

describe('what the writer writes, and how it names it', () => {
  // REVISED 2026-11-22: a qualifier and a new annotation used to be refused too.
  // Both are written now (a record is built from its fields, an edited qualifier replaces its own
  // entries). REVERSED 2026-11-24: a colour was the one change still refused; a
  // colour is view state, a `.sbd` save writes only the information (22.11.2026), so a
  // colour change is no operation and every operation the diff produces is written.
  it('writes every kind of operation the diff produces: qualifiers, new annotations, the topology', () => {
    for (const kind of ['baseEdit', 'addFeature', 'deleteFeature', 'renameFeature', 'retypeFeature', 'moveFeature', 'renoteFeature', 'setTopology'] as const) {
      expect(IMPLEMENTED_OPS.has(kind)).toBe(true)
    }
    expect(IMPLEMENTED_OPS.has('recolorFeature' as never)).toBe(false)
  })

  it('names the annotation and the field in the report, and says nothing about a colour', () => {
    const before = { sequence: 'ACGT', features: [{ ...anno('a'), color: '#111111', notes: { note: ['x'] } }] }
    const after = { sequence: 'ACGT', features: [{ ...anno('a'), color: '#222222', notes: { note: ['y'], gene: ['g'] } }] }
    const ops = diffSbdOps(before, after)
    const said = ops.map(describeOp).join(' ')
    expect(said).not.toMatch(/colou?r/i)
    expect(said).toContain('/gene')
    expect(said).toContain('/note')
    expect(said).toContain('"a"')
  })

  it('reports no change when only the colour differs', () => {
    const ops = diffSbdOps(
      diffStateOf({ sequence: 'A', features: [anno('a', { color: '#AABBCC' })] }),
      diffStateOf({ sequence: 'A', features: [anno('a', { color: '#123456' })] }),
    )
    expect(ops).toHaveLength(0)
  })
})

describe('changedNoteKeys', () => {
  it('names added, removed and changed keys, and stays quiet otherwise', () => {
    expect(changedNoteKeys({ a: ['1'] }, { a: ['1'] })).toEqual([])
    expect(changedNoteKeys({ a: ['1'] }, { a: ['2'] })).toEqual(['a'])
    expect(changedNoteKeys({}, { b: ['1'] })).toEqual(['b'])
    expect(changedNoteKeys({ c: ['1'] }, {})).toEqual(['c'])
    expect(changedNoteKeys(undefined, undefined)).toEqual([])
  })
})

describe('the name offered in the dialog', () => {
  it('is the window name with a .sbd extension, whatever it had before', () => {
    expect(suggestedSbdName('pDC128')).toBe('pDC128.sbd')
    expect(suggestedSbdName('pDC128.gb')).toBe('pDC128.sbd')
    expect(suggestedSbdName('pDC128.sbd')).toBe('pDC128.sbd')
    expect(suggestedSbdName('  ')).toBe('construct.sbd')
  })

  it('recognises a .sbd path in either case', () => {
    expect(isSbdPath('C:/x/pDC128.SBD')).toBe(true)
    expect(isSbdPath('C:/x/pDC128.gb')).toBe(false)
  })
})
