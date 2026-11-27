// A joined feature in a slice preview: its segments are in slice coordinates, like its ends (whole-app review 22.11.2026, finding
// enzymes-dialogs-and-panels-15).
//
// The clipped feature kept `locations` in CONSTRUCT coordinates. OVE checks them against the slice, reports "Annotations outside the
// sequence" and moves each one to the last base. What OVE makes of the data is asked of its own `tidyUpSequenceData`.
import { describe, expect, it } from 'vitest'
import { tidyUpSequenceData } from '@teselagen/sequence-utils'
import { clipBucket, type AnnotationBucket } from './clipAnnotations'

const SEQ_LEN = 8000
// CDS join(5000..5200,5900..6300), 0-based inclusive as OVE holds it
const spliced: AnnotationBucket = {
  cds: { id: 'cds', name: 'ndhB', type: 'CDS', start: 4999, end: 6299, forward: true, locations: [{ start: 4999, end: 5199 }, { start: 5899, end: 6299 }] },
}
const ranges = (a: { locations?: { start: number; end: number }[] } | undefined) => (a?.locations ?? []).map((l) => [l.start, l.end])

/** What the embedded view is handed for a selection, and what OVE turns it into. */
function preview(bucket: AnnotationBucket, start: number, end: number) {
  const length = end >= start ? end - start + 1 : SEQ_LEN - start + end + 1
  const features = clipBucket(bucket, start, end, SEQ_LEN)
  const tidy = tidyUpSequenceData({ sequence: 'A'.repeat(length), circular: false, features: structuredClone(features) }, { annotationsAsObjects: true }) as {
    features: Record<string, { start: number; end: number; locations?: { start: number; end: number }[] }>
  }
  return { length, features, drawn: Object.values(tidy.features) }
}

describe('clipBucket: a joined feature in a slice', () => {
  it('selection 5100..6000 over the end of exon 1, the intron and the start of exon 2: both exons sit over their own bases', () => {
    const { length, features, drawn } = preview(spliced, 5099, 5999)
    const piece = features.cds
    expect([piece.start, piece.end]).toEqual([0, 900])
    expect(ranges(piece)).toEqual([[0, 100], [800, 900]])
    // nothing handed to OVE lies outside the slice, so its "Annotations outside the sequence" notice has nothing to report
    for (const [a, b] of ranges(piece)) expect(a >= 0 && b < length).toBe(true)
    // and OVE draws the segments where they were put
    expect(ranges(drawn[0])).toEqual([[0, 100], [800, 900]])
  })

  it('a selection with only one exon in it: an ordinary range over that exon, no segments', () => {
    const { features } = preview(spliced, 5049, 5149) // inside exon 1
    expect([features.cds.start, features.cds.end]).toEqual([0, 100])
    expect(features.cds.locations).toBeUndefined()
  })

  it('a selection that begins inside the intron: the exon is drawn from its first base, not from the start of the selection', () => {
    const { features } = preview(spliced, 5499, 6099)
    expect([features.cds.start, features.cds.end]).toEqual([400, 600])
    expect(features.cds.locations).toBeUndefined()
  })

  it('a selection inside the intron keeps the feature as the range it spans', () => {
    const { features } = preview(spliced, 5399, 5599)
    expect([features.cds.start, features.cds.end]).toEqual([0, 200])
    expect(features.cds.locations).toBeUndefined()
  })

  it('the whole feature selected keeps both exons, shifted', () => {
    const { features } = preview(spliced, 4899, 6399)
    expect([features.cds.start, features.cds.end]).toEqual([100, 1400])
    expect(ranges(features.cds)).toEqual([[100, 300], [1000, 1400]])
  })

  it('control: an ordinary feature is clipped as before, other fields untouched', () => {
    const plain: AnnotationBucket = { f: { id: 'f', name: 'aadA', type: 'CDS', start: 5000, end: 5600, forward: false, color: '#abc' } }
    const { features } = preview(plain, 5099, 5999)
    expect(features.f).toEqual({ id: 'f', name: 'aadA', type: 'CDS', start: 0, end: 501, forward: false, color: '#abc' })
    expect(preview(plain, 100, 200).features).toEqual({})
  })

  it('control: a feature and a selection that both cross the origin still come out as one piece', () => {
    const wrap: AnnotationBucket = { o: { id: 'o', name: 'ori', type: 'rep_origin', start: 7900, end: 99 } }
    const { features } = preview(wrap, 7800, 199)
    expect(Object.keys(features)).toEqual(['o'])
    expect([features.o.start, features.o.end]).toEqual([100, 299])
  })
})
