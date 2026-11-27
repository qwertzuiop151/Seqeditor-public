// Issue #96: the unsaved-close dialog has to say WHAT changed, and it may never say "nothing".
import { describe, expect, it } from 'vitest'
import { describeChanges, toAnnoList, type SequenceSnapshot } from './describeChanges'

const seq = (over: Partial<SequenceSnapshot> = {}): SequenceSnapshot => ({
  kind: 'sequence',
  sequence: 'ACGTACGTAC',
  features: [{ id: 'f1', name: 'bla', start: 0, end: 5, type: 'promoter' }],
  primers: [],
  ...over,
})

describe('describeChanges', () => {
  it('says nothing when nothing changed', () => {
    expect(describeChanges(seq(), seq())).toEqual([])
  })

  it('names a length change with both numbers', () => {
    expect(describeChanges(seq(), seq({ sequence: 'ACGTACGTACGG' }))).toEqual(['Sequence 10 → 12 bases'])
  })

  it('distinguishes an edit that keeps the length', () => {
    expect(describeChanges(seq(), seq({ sequence: 'TCGTACGTAC' }))).toEqual(['Sequence edited (10 bases, length unchanged)'])
  })

  it('names added, removed and edited features rather than counting them', () => {
    const before = seq({
      features: [
        { id: 'f1', name: 'bla', start: 0, end: 5, type: 'promoter' },
        { id: 'f2', name: 'ori', start: 20, end: 40, type: 'rep_origin' },
      ],
    })
    const after = seq({
      features: [
        { id: 'f1', name: 'bla promoter', start: 0, end: 5, type: 'promoter' },
        { id: 'f3', name: 'His-tag', start: 60, end: 70, type: 'misc_feature' },
      ],
    })
    expect(describeChanges(before, after)).toEqual([
      'Features added: His-tag',
      'Features removed: ori',
      'Features edited: bla promoter (renamed from bla)',
    ])
  })

  it('reports a move and a direction change on the same feature', () => {
    const after = seq({ features: [{ id: 'f1', name: 'bla', start: 9, end: 30, type: 'promoter', strand: -1 }] })
    expect(describeChanges(seq(), after)).toEqual(['Features edited: bla (moved, direction changed)'])
  })

  it('keeps primers in their own line — they are the bucket the user thinks in', () => {
    const after = seq({ primers: [{ id: 'p1', name: 'oDC210' }] })
    expect(describeChanges(seq(), after)).toEqual(['Primers added: oDC210'])
  })

  it('caps the names but says how many are hidden', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, name: `f${i}` }))
    expect(describeChanges(seq({ features: [] }), seq({ features: many }))).toEqual([
      'Features added: f0, f1, f2, f3, f4, f5 and 3 more',
    ])
  })

  it('reads OVE id-keyed objects as well as arrays — features live as objects in the store', () => {
    const asObject = { a: { id: 'f1', name: 'bla', start: 0, end: 5 } }
    expect(toAnnoList(asObject)).toEqual(toAnnoList([{ id: 'f1', name: 'bla', start: 0, end: 5 }]))
    expect(toAnnoList(undefined)).toEqual([])
  })

  it('summarises a design by its elements', () => {
    const before = { kind: 'design' as const, title: 'A', boxes: [{ id: 'b1', label: 'x' }] }
    const after = { kind: 'design' as const, title: 'B', boxes: [{ id: 'b1', label: 'y' }, { id: 'b2' }] }
    expect(describeChanges(before, after)).toEqual(['Renamed to B', '1 element added', '1 element edited'])
  })
})
