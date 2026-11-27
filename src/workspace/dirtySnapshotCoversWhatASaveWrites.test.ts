// The dirty comparison sees every edit a save would write (whole-app review 22.11.2026, finding workspace-windows-and-documents-13).
//
// The snapshot kept id, name, start, end, type and strand of an annotation and nothing of the record itself. A qualifier added in the
// annotation dialog, a direction set to "both" or "none" (OVE leaves the strand at 1 for those), the segments of a joined feature, the bases
// of a primer and the record's name and description changed the file a save writes but not the snapshot: no dot on the pill, no question on
// close, the edit gone.
//
// Real code: the snapshot the Workspace takes (`sequenceSnapshot`) and the comparison of useDirtyDocs (`dirtyAgainst`).
import { describe, expect, it } from 'vitest'
import { describeChanges, sequenceSnapshot } from './describeChanges'
import { dirtyAgainst } from './useDirtyDocs'

type Ann = Record<string, unknown>
const doc = (over: { features?: Record<string, Ann>; primers?: Record<string, Ann>; [k: string]: unknown } = {}) => ({
  name: 'pTest',
  description: 'expression vector',
  circular: true,
  sequence: 'ACGT'.repeat(50),
  features: {
    f1: { id: 'f1', name: 'aadA', type: 'CDS', start: 10, end: 99, strand: 1, forward: true, arrowheadType: 'TOP', notes: { gene: ['aadA'] } },
    f2: { id: 'f2', name: 'ndhB', type: 'CDS', start: 100, end: 180, strand: 1, forward: true, locations: [{ start: 100, end: 120 }, { start: 150, end: 180 }] },
  } as Record<string, Ann>,
  primers: { p1: { id: 'p1', name: 'oJF1', type: 'primer_bind', start: 20, end: 39, strand: 1, forward: true, bases: 'ACGTACGTACGTACGTACGT' } } as Record<string, Ann>,
  ...over,
})
const withFeature = (id: string, patch: Ann) => { const d = doc(); return { ...d, features: { ...d.features, [id]: { ...d.features[id], ...patch } } } }

/** What useDirtyDocs does: the signature at the last save against the signature now. */
const isDirty = (saved: unknown, now: unknown) => dirtyAgainst({ sig: JSON.stringify(sequenceSnapshot(saved)) }, JSON.stringify(sequenceSnapshot(now)))

describe('the unsaved-changes comparison covers what a save writes', () => {
  it('control: an unchanged document is clean, a renamed feature is not', () => {
    expect(isDirty(doc(), doc())).toBe(false)
    expect(isDirty(doc(), withFeature('f1', { name: 'aadA2' }))).toBe(true)
  })

  it('a qualifier added or changed in the annotation dialog', () => {
    expect(isDirty(doc(), withFeature('f1', { notes: { gene: ['aadA'], note: ['spectinomycin resistance'] } }))).toBe(true)
    expect(isDirty(doc(), withFeature('f1', { notes: { gene: ['aadA1'] } }))).toBe(true)
    expect(describeChanges(sequenceSnapshot(doc()), sequenceSnapshot(withFeature('f1', { notes: { gene: ['aadA1'] } })))).toEqual(['Features edited: aadA (qualifiers changed)'])
    // beside another change of the same feature it is named with it
    expect(describeChanges(sequenceSnapshot(doc()), sequenceSnapshot(withFeature('f1', { name: 'aadA2', notes: { gene: ['aadA1'] } })))).toEqual(['Features edited: aadA2 (renamed from aadA, qualifiers changed)'])
  })

  it('a direction set to both or none, where the strand stays as it was', () => {
    expect(isDirty(doc(), withFeature('f1', { arrowheadType: 'BOTH' }))).toBe(true)
    expect(isDirty(doc(), withFeature('f1', { arrowheadType: 'NONE' }))).toBe(true)
    expect(describeChanges(sequenceSnapshot(doc()), sequenceSnapshot(withFeature('f1', { arrowheadType: 'BOTH' })))).toEqual(['Features edited: aadA (direction changed)'])
  })

  it('the segments of a joined feature whose outer ends stay', () => {
    expect(isDirty(doc(), withFeature('f2', { locations: [{ start: 100, end: 130 }, { start: 150, end: 180 }] }))).toBe(true)
    expect(describeChanges(sequenceSnapshot(doc()), sequenceSnapshot(withFeature('f2', { locations: [{ start: 100, end: 130 }, { start: 150, end: 180 }] })))).toEqual(['Features edited: ndhB (moved)'])
  })

  it('the bases of a primer', () => {
    const d = doc()
    const edited = { ...d, primers: { p1: { ...d.primers.p1, bases: 'ACGTACGTACGTACGTACGA' } } }
    expect(isDirty(d, edited)).toBe(true)
    expect(describeChanges(sequenceSnapshot(d), sequenceSnapshot(edited))).toEqual(['Primers edited: oJF1 (bases changed)'])
  })

  it('the name and the description of the record', () => {
    expect(isDirty(doc(), doc({ description: 'expression vector, tested' }))).toBe(true)
    expect(isDirty(doc(), doc({ name: 'pTest2' }))).toBe(true)
    expect(describeChanges(sequenceSnapshot(doc()), sequenceSnapshot(doc({ description: 'expression vector, tested' })))).toEqual(['Description changed'])
  })

  it('a Part of the record', () => {
    const withPart = (name: string) => doc({ parts: { x: { id: 'x', name, type: 'misc_feature', start: 0, end: 9 } } })
    expect(isDirty(withPart('insert'), withPart('insert'))).toBe(false)
    expect(isDirty(withPart('insert'), withPart('insert 2'))).toBe(true)
    expect(isDirty(doc(), withPart('insert'))).toBe(true)
    // a record without Parts signs as before: an empty bucket leaves no trace
    expect(JSON.stringify(sequenceSnapshot(doc({ parts: {} })))).toBe(JSON.stringify(sequenceSnapshot(doc())))
  })

  it('what is not written stays out: selection, caret, view state', () => {
    const viewed = { ...doc(), selectionLayer: { start: 5, end: 9 }, caretPosition: 7, stateTrackingId: 'x' }
    expect(isDirty(doc(), viewed)).toBe(false)
  })

  // REVISED 22.11.2026: a changed qualifier used to be the example of "a change the dialog cannot name", with an empty
  // list as the required answer. Qualifiers, primer bases and the description are named now (asserted above); what is left without a
  // line is a Part, which the app does not work with, and there the list stays empty and the dialog says it cannot itemize.
  it('a change in a Part alone leaves the list empty, which the dialog words as "cannot be itemized"', () => {
    const withPart = (name: string) => doc({ parts: { x: { id: 'x', name, type: 'misc_feature', start: 0, end: 9 } } })
    expect(describeChanges(sequenceSnapshot(withPart('insert')), sequenceSnapshot(withPart('insert 2')))).toEqual([])
  })
})
