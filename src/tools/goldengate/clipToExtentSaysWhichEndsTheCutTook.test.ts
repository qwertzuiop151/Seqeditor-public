// Golden Gate: which pieces of an annotation lie inside a fragment, and whether the cut took a piece off at its left end, at its right end, or at both. Found by the mutation test of the core
// (dev/golden-gate/golden-gate-core-mutation-test.mjs): `cutEnd` taken one base wider changed no test of the module, only the end-to-end gate (a feature that ends exactly at the last base of the
// fragment was said to continue). The extent is bases 100 to 149 of a circle of 500. Every expected value follows from where the feature is put.
import { describe, expect, it } from 'vitest'
import { clipToExtent, featureTouchesExtent, type SourceFeature } from './assemble'

const N = 500
const feature = (start: number, end: number): SourceFeature => ({ name: 'f', type: 'misc_feature', start, end, strand: 1, qualifiers: {} })
const clip = (start: number, end: number) => clipToExtent(feature(start, end), 100, 50, N)

describe('a feature that lies in the extent', () => {
  it('is whole where it begins at the first base and ends at the last base of the extent, and the cut took nothing at either end', () => {
    expect(clip(100, 149)).toEqual([{ lo: 0, hi: 49, whole: true, cutStart: false, cutEnd: false, flen: 50 }])
    expect(clip(145, 149)).toEqual([{ lo: 45, hi: 49, whole: true, cutStart: false, cutEnd: false, flen: 5 }])
  })

  it('has its right end cut where it goes on one base past the extent, and its left end cut where it begins one base before it', () => {
    expect(clip(145, 150)).toEqual([{ lo: 45, hi: 49, whole: false, cutStart: false, cutEnd: true, flen: 6 }])
    expect(clip(99, 104)).toEqual([{ lo: 0, hi: 4, whole: false, cutStart: true, cutEnd: false, flen: 6 }])
  })

  it('has both ends cut where it goes past both, and is not in the extent at all one base beyond either end', () => {
    expect(clip(90, 160)).toEqual([{ lo: 0, hi: 49, whole: false, cutStart: true, cutEnd: true, flen: 71 }])
    expect(clip(150, 160)).toEqual([])
    expect(clip(90, 99)).toEqual([])
    expect(featureTouchesExtent(feature(150, 160), 100, 50, N)).toBe(false)
    expect(featureTouchesExtent(feature(149, 160), 100, 50, N)).toBe(true)
  })

  it('across the origin of the circle is clipped as it lies on the circle: a feature from 490 round to 109 holds bases 0 to 9 of the extent', () => {
    expect(clipToExtent(feature(490, 109), 100, 50, N)).toEqual([{ lo: 0, hi: 9, whole: false, cutStart: true, cutEnd: false, flen: 120 }])
    // the extent itself across the origin: bases 480 to 529 (that is 480 to 499 and 0 to 29); a feature at 495 to 5 lies in it from its 15th base on
    expect(clipToExtent(feature(495, 5), 480, 50, N)).toEqual([{ lo: 15, hi: 25, whole: true, cutStart: false, cutEnd: false, flen: 11 }])
  })

  it('over the whole circle is in the extent in two pieces where it begins inside the extent: both say that the feature goes on', () => {
    // the feature covers all 500 bases: it begins at 120 and runs round to 119; the extent is 100 to 149: bases 120 to 149 hold its beginning (it goes on to the right), bases 100 to 119 its end (it came from the left)
    const pieces = clipToExtent(feature(120, 119), 100, 50, N)
    expect(pieces).toContainEqual({ lo: 20, hi: 49, whole: false, cutStart: false, cutEnd: true, flen: N })
    expect(pieces).toContainEqual({ lo: 0, hi: 19, whole: false, cutStart: true, cutEnd: false, flen: N })
    expect(pieces).toHaveLength(2)
  })
})
