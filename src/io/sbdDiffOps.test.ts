// Turning two document STATES into the OPERATIONS a .sbd writer needs.
//
// The cases that matter are the ones where a naive diff gives a plausible wrong answer: a rename
// read as delete-plus-add, a move read as two edits, a sequence change reported against the wrong
// coordinate base.
import { describe, expect, it } from 'vitest'
import { describeOp, diffSbdOps, diffSequence, planSbdWrite, type DiffFeature, type DiffState } from './sbdDiffOps'

const f = (over: Partial<DiffFeature> & { id: string }): DiffFeature => ({
  name: 'x',
  type: 'misc_feature',
  start: 10,
  end: 20,
  forward: true,
  ...over,
})

const state = (sequence: string, features: DiffFeature[] = []): DiffState => ({ sequence, features })

describe('diffSequence', () => {
  it('reports nothing when the bases are unchanged', () => {
    expect(diffSequence('ACGT', 'ACGT')).toBeNull()
  })

  it('reports an insert with a 1-BASED start, which is what the writer wants', () => {
    expect(diffSequence('ACGT', 'ACNNGT')).toEqual({ kind: 'baseEdit', start: 3, deleted: 0, inserted: 'NN' })
    expect(diffSequence('ACGT', 'NNACGT')).toEqual({ kind: 'baseEdit', start: 1, deleted: 0, inserted: 'NN' })
  })

  it('reports a delete and a replacement', () => {
    expect(diffSequence('ACGTACGT', 'ACGT')).toEqual({ kind: 'baseEdit', start: 5, deleted: 4, inserted: '' })
    expect(diffSequence('ACGT', 'AGGT')).toEqual({ kind: 'baseEdit', start: 2, deleted: 1, inserted: 'G' })
  })

  it('covers two separate changes with ONE wider edit rather than guessing an order', () => {
    // A cleverer multi-edit diff would have to be right about application order, and every edit
    // shifts the coordinates of the next. One correct edit beats two plausible ones.
    const op = diffSequence('AAACCCGGG', 'AATCCCGTG')!
    expect(op.kind).toBe('baseEdit')
    expect('AAACCCGGG'.slice(0, op.start - 1) + op.inserted + 'AAACCCGGG'.slice(op.start - 1 + op.deleted))
      .toBe('AATCCCGTG')
  })

  it('round-trips: applying the reported edit reproduces the target', () => {
    const cases: [string, string][] = [
      ['ACGTACGTAC', 'ACGTTTACGTAC'],
      ['ACGTACGTAC', 'AC'],
      ['', 'ACGT'],
      ['ACGT', ''],
      ['ACGTACGT', 'ACGTACGT'],
    ]
    for (const [a, b] of cases) {
      const op = diffSequence(a, b)
      const applied = op ? a.slice(0, op.start - 1) + op.inserted + a.slice(op.start - 1 + op.deleted) : a
      expect(applied).toBe(b)
    }
  })
})

describe('diffSbdOps', () => {
  it('calls a rename a rename, not a delete plus an add', () => {
    const before = state('ACGT', [f({ id: '1', name: 'bla' })])
    const after = state('ACGT', [f({ id: '1', name: 'bla_RENAMED' })])
    expect(diffSbdOps(before, after)).toEqual([
      { kind: 'renameFeature', id: '1', from: 'bla', to: 'bla_RENAMED' },
    ])
  })

  it('is not fooled by two features sharing a name', () => {
    // `bla` occurs twice in the real construct (a gene and a promoter). Matching on the name would
    // pair the wrong two and report a phantom move.
    const before = state('ACGT', [f({ id: '1', name: 'bla', start: 10 }), f({ id: '2', name: 'bla', start: 50, end: 60 })])
    const after = state('ACGT', [f({ id: '1', name: 'bla', start: 10 }), f({ id: '2', name: 'bla', start: 50, end: 60 })])
    expect(diffSbdOps(before, after)).toEqual([])
  })

  it('reports a move, a retype and a rename separately on the same feature', () => {
    const before = state('ACGT', [f({ id: '1', name: 'a', type: 'misc_feature', start: 10, end: 20 })])
    const after = state('ACGT', [f({ id: '1', name: 'b', type: 'CDS', start: 30, end: 40 })])
    const kinds = diffSbdOps(before, after).map((o) => o.kind)
    expect(kinds).toEqual(['renameFeature', 'retypeFeature', 'moveFeature'])
  })

  it('treats a strand flip as a move, because that is what the record stores', () => {
    const before = state('ACGT', [f({ id: '1', forward: true })])
    const after = state('ACGT', [f({ id: '1', forward: false })])
    expect(diffSbdOps(before, after).map((o) => o.kind)).toEqual(['moveFeature'])
  })

  it('puts the base edit FIRST, before anything that has coordinates', () => {
    const before = state('ACGTACGT', [f({ id: '1' })])
    const after = state('ACGTTTACGT', [f({ id: '1', name: 'renamed' }), f({ id: '2', name: 'new' })])
    const kinds = diffSbdOps(before, after).map((o) => o.kind)
    expect(kinds[0]).toBe('baseEdit')
    // deletes before adds, so the directory does not grow around a slot that is going away
    expect(kinds.indexOf('addFeature')).toBeGreaterThan(kinds.indexOf('renameFeature'))
  })

  it('reports adds and deletes with the whole feature, so the caller can build the record', () => {
    const before = state('ACGT', [f({ id: '1', name: 'gone' })])
    const after = state('ACGT', [f({ id: '2', name: 'fresh', type: 'CDS' })])
    const ops = diffSbdOps(before, after)
    expect(ops).toEqual([
      { kind: 'deleteFeature', feature: expect.objectContaining({ name: 'gone' }) },
      { kind: 'addFeature', feature: expect.objectContaining({ name: 'fresh', type: 'CDS' }) },
    ])
  })
})

describe('planSbdWrite', () => {
  // REVISED 2026-11-22: ADD used to be the guarded operation here. It is written
  // now. REVERSED 2026-11-24: a colour change was the one change still refused
  // (`recolorFeature`). A colour is view state and a `.sbd` save writes only the information
  // (22.11.2026), so it is no operation at all, and nothing is left to guard.
  // The colour itself is no longer part of the diff state at all (sbdSave.test.ts, 'reports no change when only the colour differs').
  it('writes every change it sees', () => {
    const before = state('ACGT', [f({ id: '1', name: 'gone' }), f({ id: '3', name: 'kept' })])
    const after = state('ACGTT', [f({ id: '2', name: 'fresh' }), f({ id: '3', name: 'kept' })])
    const plan = planSbdWrite(before, after)
    expect(plan.supported.filter((o) => o.kind !== 'moveFeature').map((o) => o.kind).sort()).toEqual(['addFeature', 'baseEdit', 'deleteFeature'])
    expect(plan.unsupported).toEqual([])
    expect(plan.ops.some((o) => (o as { id?: string }).id === '3' && o.kind !== 'moveFeature')).toBe(false)
  })

  it('sees a changed segment of a join, and a topology change', () => {
    const join = (second: number) => f({ id: '1', name: 'j', start: 0, end: 30, locations: [{ start: 0, end: 10 }, { start: second, end: 30 }] })
    const before = { ...state('ACGT'.repeat(10), [join(20)]), circular: true }
    const after = { ...state('ACGT'.repeat(10), [join(22)]), circular: false }
    expect(planSbdWrite(before, after).ops.map((o) => o.kind)).toEqual(['moveFeature', 'setTopology'])
    expect(planSbdWrite(before, before).ops).toEqual([])
  })

  it('describes every operation in English, for a refusal a user can act on', () => {
    // The feature lies in front of the deleted bases, so the base edit does not touch its record.
    const before = state('ACGTACGT', [f({ id: '1', name: 'old', start: 0, end: 2 })])
    const after = state('ACGT', [f({ id: '1', name: 'new', start: 0, end: 2 })])
    const said = planSbdWrite(before, after).ops.map(describeOp)
    expect(said).toEqual(['delete 4 bases at 5', 'rename "old" to "new"'])
  })
})

// Whole-app review 22.11.2026: the bases are diffed as ONE edit from the first to the last changed
// base, and the writer moves every stored coordinate across that edit. A feature the document did
// not move, lying inside the replaced stretch, was left collapsed in the file. The diff now asks the
// writer's own coordinate rule where the edit leaves each record, and holds it in place otherwise.
describe('diffSbdOps holds a record where the document has it', () => {
  const bases = (n: number, ch = 'A') => ch.repeat(n)

  it('two substitutions around an unmoved feature: the feature gets a `keep` move back to its place', () => {
    const before = state(bases(100), [f({ id: '1', start: 40, end: 60 })])
    const after = state(`${bases(9)}C${bases(79)}C${bases(10)}`, [f({ id: '1', start: 40, end: 60 })])
    const ops = diffSbdOps(before, after)
    // 0-based 9 and 89 changed: one edit from the first to the last changed base, 81 bases wide.
    expect(ops[0]).toEqual({ kind: 'baseEdit', start: 10, deleted: 81, inserted: `C${bases(79)}C` })
    expect(ops.slice(1)).toEqual([{ kind: 'moveFeature', id: '1', from: { start: 40, end: 60, forward: true }, to: { start: 40, end: 60, forward: true }, keep: true }])
  })

  it('a feature in front of the edit, and one the edit shifts exactly as the document did, need nothing', () => {
    // Insert 5 bases at 0-based 50: the feature at 10..20 is in front, the feature at 70..80 moves to 75..85.
    const before = state(bases(100), [f({ id: 'front', start: 10, end: 20 }), f({ id: 'behind', start: 70, end: 80 })])
    const after = state(`${bases(50)}CCCCC${bases(50)}`, [f({ id: 'front', start: 10, end: 20 }), f({ id: 'behind', start: 75, end: 85 })])
    const ops = diffSbdOps(before, after)
    expect(ops.filter((o) => o.kind === 'moveFeature')).toEqual([
      // The document moved it, so it is an ordinary move (reported), not a `keep`.
      { kind: 'moveFeature', id: 'behind', from: { start: 70, end: 80, forward: true }, to: { start: 75, end: 85, forward: true } },
    ])
  })

  it('a substitution in front of an insert: the unmoved feature between them is held in place', () => {
    // Substitution at 0-based 10, insert of 5 at 0-based 90: one wide edit from 11 (1-based) that
    // changes the length. The feature at 40..60 did not move in the document.
    const before = state(bases(100), [f({ id: 'mid', start: 40, end: 60 })])
    const after = state(`${bases(10)}C${bases(79)}GGGGG${bases(10)}`, [f({ id: 'mid', start: 40, end: 60 })])
    const moves = diffSbdOps(before, after).filter((o) => o.kind === 'moveFeature')
    expect(moves).toEqual([{ kind: 'moveFeature', id: 'mid', from: { start: 40, end: 60, forward: true }, to: { start: 40, end: 60, forward: true }, keep: true }])
  })

  it('no base edit, no `keep` move', () => {
    const before = state(bases(100), [f({ id: '1', start: 40, end: 60 })])
    expect(diffSbdOps(before, before)).toEqual([])
  })
})
