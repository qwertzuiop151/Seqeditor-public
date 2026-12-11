// Verifies that Slide map entries sync live with feature additions, edits, and deletions
// in their source construct while preserving existing user overrides and closed-tab snapshots.
import { describe, expect, it } from 'vitest'
import { defaultSelection, mapInputFromSequenceData, sliceMapInput } from './linearMap'
import { syncConstructEntry, type SyncableConstructEntry } from './liveConstructSync'

function makeEntry(sd: Parameters<typeof mapInputFromSequenceData>[0], region?: { start: number; end: number; total: number } | null): SyncableConstructEntry {
  const full = mapInputFromSequenceData(sd)
  const input = region ? sliceMapInput(full, region.start, region.end) : full
  return {
    input,
    region: region ?? null,
    on: new Set(defaultSelection(input)),
    labels: {},
    klass: {},
    shapes: {},
  }
}

describe('syncConstructEntry', () => {
  const seq = 'acgt'.repeat(500) // 2,000 bp

  it('adds newly created features live while preserving existing ticks, labels, colours, and shapes', () => {
    const initial = makeEntry({
      sequence: seq,
      features: [
        { id: 'f-1', name: 'Prrn', type: 'promoter', start: 99, end: 249, forward: true },
        { id: 'f-2', name: 'GFP', type: 'CDS', start: 299, end: 1099, forward: true },
      ],
    })
    // User unticks Prrn, renames GFP on the slide, and overrides GFP colour and shape.
    initial.on.delete(0)
    initial.labels[1] = 'sfGFP'
    initial.klass[1] = 'utr'
    initial.shapes[1] = 'chevron'

    // Now the user adds a new misc_feature and a new terminator in the construct map (inserting before f-2 to shift indices).
    const updated = syncConstructEntry(initial, {
      sequence: seq,
      features: [
        { id: 'f-1', name: 'Prrn', type: 'promoter', start: 99, end: 249, forward: true },
        { id: 'f-new-misc', name: 'Custom region', type: 'misc_feature', start: 255, end: 290, forward: true },
        { id: 'f-2', name: 'GFP', type: 'CDS', start: 299, end: 1099, forward: true },
        { id: 'f-new-term', name: 'TpsbA', type: 'terminator', start: 1120, end: 1299, forward: true },
      ],
    })

    expect(updated.input.features.map((f) => f.label)).toEqual(['Prrn', 'Custom region', 'GFP', 'TpsbA'])
    // Existing Prrn stays unticked.
    expect(updated.on.has(0)).toBe(false)
    // Newly created misc_feature is immediately available in the list (unticked by default).
    expect(updated.on.has(1)).toBe(false)
    // Existing GFP shifted from index 1 -> 2 and kept ALL user choices.
    expect(updated.on.has(2)).toBe(true)
    expect(updated.labels[2]).toBe('sfGFP')
    expect(updated.klass[2]).toBe('utr')
    expect(updated.shapes[2]).toBe('chevron')
    // Newly created terminator is both in the list and auto-ticked as a default slide class.
    expect(updated.on.has(3)).toBe(true)
  })

  it('syncs features inside a sliced selection region and keeps snapshot when source tab closes', () => {
    const baseSd = {
      sequence: seq,
      features: [{ id: 'f-1', name: 'GFP', type: 'CDS', start: 599, end: 1199, forward: true }],
    }
    const entry = makeEntry(baseSd, { start: 500, end: 1500, total: 2000 })
    const withNew = syncConstructEntry(entry, {
      sequence: seq,
      features: [
        ...baseSd.features,
        { id: 'f-in', name: 'Tag', type: 'CDS', start: 1210, end: 1350, forward: true },
        { id: 'f-out', name: 'Outside', type: 'CDS', start: 10, end: 200, forward: true },
      ],
    })
    expect(withNew.input.features.map((f) => f.label)).toEqual(['GFP', 'Tag'])

    // Closing the source construct tab (undefined sequenceData) keeps the last known map intact.
    expect(syncConstructEntry(withNew, undefined)).toBe(withNew)
  })

  it('returns the same reference when nothing changed (no render churn)', () => {
    const sd = {
      sequence: seq,
      features: [{ id: 'f-1', name: 'GFP', type: 'CDS', start: 299, end: 1099, forward: true }],
    }
    const entry = makeEntry(sd)
    expect(syncConstructEntry(entry, sd)).toBe(entry)
  })
})
