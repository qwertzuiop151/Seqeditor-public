import { describe, it, expect } from 'vitest'
import { reconcileDirection, retargetDirectionInNote } from './reconcileDirection'
import { genbankTextOf } from './exportSequence'

const seq = (features: Record<string, unknown>) =>
  ({ name: 'probe', sequence: 'ATGC'.repeat(50), circular: true, features, primers: {}, parts: {} }) as never

const directionLines = (text: string) =>
  text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('/direction'))

describe('reconcileDirection — one statement of direction in the exported file (#88)', () => {
  // The measured failure: the file said /direction=LEFT, so the note was restored at load; the user
  // then chose "no direction". Both were written, and a reader takes the first — so SnapGene showed
  // the OLD direction while SeqEditor showed the new one.
  it('a changed orientation does not leave the old /direction beside the new one', () => {
    const text = genbankTextOf(seq({
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            arrowheadType: 'NONE', notes: { direction: ['LEFT'] } },
    }))
    expect(directionLines(text)).toEqual(['/direction="NONE"'])
  })

  it('switching back to one arrowhead removes the qualifier entirely', () => {
    const text = genbankTextOf(seq({
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            arrowheadType: 'TOP', notes: { direction: ['BOTH'] } },
    }))
    expect(directionLines(text)).toEqual([])
  })

  it('bidirectional is written once, not twice', () => {
    const text = genbankTextOf(seq({
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            arrowheadType: 'BOTH', notes: { direction: ['BOTH'] } },
    }))
    expect(directionLines(text)).toEqual(['/direction="BOTH"'])
  })

  // The other half of the promise: an untouched file must round-trip unchanged. A feature the user
  // never opened has no arrowheadType (the parser only sets it for BOTH and NONE), and LEFT/RIGHT
  // survive ONLY through the restored note — so this module must not touch them.
  it('leaves a feature alone when the dialog has not spoken (no arrowheadType)', () => {
    const text = genbankTextOf(seq({
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            notes: { direction: ['LEFT'] } },
    }))
    expect(directionLines(text)).toEqual(['/direction="LEFT"'])
  })

  it('does not mutate the live document — the export works on its own copy', () => {
    const features = {
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            arrowheadType: 'NONE', notes: { direction: ['LEFT'] } },
    }
    genbankTextOf(seq(features))
    expect(features.f1.notes.direction).toEqual(['LEFT'])
  })
})

// SnapGene states the direction INSIDE a note value, beside the colour: "color: #ff8080;
// direction: LEFT" (218 occurrences in the corpus on this machine). Preserving that verbatim is
// right for an untouched feature and wrong for a changed one — SnapGene would draw the old arrow.
describe("SnapGene's own convention, the note segment", () => {
  it('rewrites the segment and keeps everything else in the note', () => {
    expect(retargetDirectionInNote('color: #ff8080; direction: LEFT', 'BOTH'))
      .toBe('color: #ff8080; direction: BOTH')
  })
  it('drops the segment when the feature became unidirectional', () => {
    // No dangling separator: the remaining segments are re-joined, they are not blanked in place.
    expect(retargetDirectionInNote('color: #ff8080; direction: LEFT', null)).toBe('color: #ff8080')
  })
  it('leaves a note without a direction segment untouched', () => {
    expect(retargetDirectionInNote('color: #ff8080', 'NONE')).toBe('color: #ff8080')
  })
  it('through the real export: the note and the qualifier agree afterwards', () => {
    const text = genbankTextOf(seq({
      f1: { id: 'f1', name: 'flank', type: 'misc_feature', start: 10, end: 60, strand: 1,
            arrowheadType: 'BOTH', notes: { note: ['color: #ff8080; direction: LEFT'] } },
    }))
    expect(directionLines(text)).toEqual(['/direction="BOTH"'])
    expect(text).toContain('direction: BOTH')
    expect(text).not.toContain('direction: LEFT')
  })
  it('a note that was ONLY a direction disappears rather than becoming empty', () => {
    const f = { arrowheadType: 'TOP', notes: { note: ['direction: LEFT'] } as Record<string, unknown> }
    reconcileDirection([f])
    expect(f.notes.note).toBeUndefined()
  })
})
