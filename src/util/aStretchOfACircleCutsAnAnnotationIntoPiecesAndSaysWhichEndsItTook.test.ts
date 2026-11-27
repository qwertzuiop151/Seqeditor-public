// The one clipping of an annotation to a stretch of a circle (util/rangeGeometry.ts): which bases of the annotation lie in the stretch, as pieces counted from the stretch's first base, and which end of each
// piece the cut took. Golden Gate clips the annotations of a fragment with it (not joined), Custom cloning the annotations of a part, the enzyme preview and the primer check the spans (joined). Expected values
// come from walking the circle base by base (the place of every base within the annotation), never from the arithmetic under test: every annotation against every stretch of every small circle.
import { describe, expect, it } from 'vitest'
import { annotationPieces, clipToRange, clipToRangeWithEnds, joinAbuttingPieces, rangeLength, type AnnotationPiece } from './rangeGeometry'

/**
 * The pieces of an annotation (0-based inclusive, `annEnd < annStart` across the origin) in the stretch of `stretchLength` bases from `stretchStart`, found by walking the stretch. A piece is a run of bases of the
 * annotation; where a base follows the one before it in the annotation the run goes on, not joined: it also goes on across a base that does not follow (the end of a feature over the whole circle meeting
 * its own beginning). It begins at the annotation's first base or it does not, ends at its last or it does not, and a piece that holds every base was not cut.
 */
function walked(annStart: number, annEnd: number, stretchStart: number, stretchLength: number, n: number, joined: boolean): AnnotationPiece[] {
  const length = annEnd >= annStart ? annEnd - annStart + 1 : n - annStart + annEnd + 1
  const runs: { from: number; to: number; first: number; last: number }[] = []
  for (let j = 0; j < stretchLength; j++) {
    const place = (((stretchStart + j - annStart) % n) + n) % n // which base of the annotation this base of the stretch is, if it is one of them
    if (place >= length) continue
    const run = runs[runs.length - 1]
    if (run && run.to === j && (joined || run.last + 1 === place)) {
      run.to = j + 1
      run.last = place
    } else runs.push({ from: j, to: j + 1, first: place, last: place })
  }
  return runs.map((r) => {
    const whole = r.to - r.from === length
    return { from: r.from, to: r.to, cutStart: !whole && r.first !== 0, cutEnd: !whole && r.last !== length - 1, length }
  })
}
const byPlace = (list: AnnotationPiece[]) => [...list].sort((a, b) => a.from - b.from)

describe('annotationPieces: the pieces of an annotation in a stretch of a circle', () => {
  it('are the runs of its bases in the stretch, each with the ends the cut took: every annotation against every stretch of every circle of 1 to 9 bases', () => {
    let compared = 0
    let withPieces = 0
    const wrong: string[] = []
    for (let n = 1; n <= 9; n++)
      for (let as = 0; as < n; as++)
        for (let ae = 0; ae < n; ae++)
          for (let ss = 0; ss < n; ss++)
            for (let sl = 1; sl <= n; sl++) {
              const got = byPlace(annotationPieces(as, ae, ss, sl, n))
              const want = walked(as, ae, ss, sl, n, false)
              compared++
              if (want.length) withPieces++
              if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`circle ${n}, annotation ${as}..${ae}, stretch ${ss}+${sl}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`)
            }
    expect(compared).toBeGreaterThan(15000)
    expect(withPieces).toBeGreaterThan(8000)
    expect(wrong.slice(0, 3)).toEqual([])
  })

  it('has no piece for a stretch with no base or for a circle with none', () => {
    expect(annotationPieces(2, 5, 0, 0, 10)).toEqual([])
    expect(annotationPieces(2, 5, 0, 10, 0)).toEqual([])
  })

  it('does not join the end and the beginning of a feature over the whole circle that begins inside the stretch: two pieces, the beginning first, each saying that the feature goes on', () => {
    // 500 bases, the feature runs from 120 round to 119; the stretch is bases 100 to 149: bases 120 to 149 hold its beginning, bases 100 to 119 its end
    const pieces = annotationPieces(120, 119, 100, 50, 500)
    expect(pieces).toEqual([
      { from: 20, to: 50, cutStart: false, cutEnd: true, length: 500 },
      { from: 0, to: 20, cutStart: true, cutEnd: false, length: 500 },
    ])
  })

  it('says which end the cut took: an annotation that begins one base before the stretch, one that ends one base after it, one that lies inside', () => {
    expect(annotationPieces(99, 104, 100, 50, 500)).toEqual([{ from: 0, to: 5, cutStart: true, cutEnd: false, length: 6 }])
    expect(annotationPieces(145, 150, 100, 50, 500)).toEqual([{ from: 45, to: 50, cutStart: false, cutEnd: true, length: 6 }])
    expect(annotationPieces(100, 149, 100, 50, 500)).toEqual([{ from: 0, to: 50, cutStart: false, cutEnd: false, length: 50 }])
    expect(annotationPieces(150, 160, 100, 50, 500)).toEqual([])
  })

  it('counts a stretch and an annotation across the origin of the circle on past the origin', () => {
    // the stretch is bases 480 to 529 of a circle of 500 (480 to 499 and 0 to 29); a feature at 495 to 5 lies in it from its 15th base on
    expect(annotationPieces(495, 5, 480, 50, 500)).toEqual([{ from: 15, to: 26, cutStart: false, cutEnd: false, length: 11 }])
  })
})

describe('joinAbuttingPieces and clipToRangeWithEnds: the pieces that touch are one piece', () => {
  it('joins the two pieces of a feature over the whole circle into one that says it goes on at both ends, and leaves pieces with a gap between them apart', () => {
    const joined = joinAbuttingPieces(annotationPieces(120, 119, 100, 50, 500))
    expect(joined).toEqual([{ from: 0, to: 50, cutStart: true, cutEnd: true, length: 500 }])
    // a feature 40..9 that wraps out of the stretch 0..49: its pieces 40..49 and 0..9 have bases between them
    expect(clipToRangeWithEnds(40, 9, 0, 49, 100)).toEqual([
      { from: 0, to: 10, cutStart: true, cutEnd: false, length: 70 },
      { from: 40, to: 50, cutStart: false, cutEnd: true, length: 70 },
    ])
  })

  it('says a piece that holds every base of the annotation was cut at neither end, even where the stretch is the whole circle and the annotation begins inside it', () => {
    // the whole circle read from base 30: the feature over the whole circle that begins at 120 is in it in two pieces, 30..119 (its end) and 120..29 (its beginning), which together hold all of it
    expect(clipToRangeWithEnds(120, 119, 30, 29, 200)).toEqual([{ from: 0, to: 200, cutStart: false, cutEnd: false, length: 200 }])
  })

  it('is, for every annotation against every stretch of every circle of 1 to 9 bases, the runs of its bases in the stretch, joined', () => {
    let compared = 0
    const wrong: string[] = []
    for (let n = 1; n <= 9; n++)
      for (let as = 0; as < n; as++)
        for (let ae = 0; ae < n; ae++)
          for (let s = 0; s < n; s++)
            for (let e = 0; e < n; e++) {
              const got = clipToRangeWithEnds(as, ae, s, e, n)
              const want = walked(as, ae, s, rangeLength(s, e, n), n, true)
              compared++
              if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`circle ${n}, annotation ${as}..${ae}, selection ${s}..${e}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`)
            }
    expect(compared).toBeGreaterThan(15000)
    expect(wrong.slice(0, 3)).toEqual([])
  })

  it('cuts an annotation that ends past the last base at the last base, as OVE leaves one of a linear sequence whose start lies after its end (its end is set to the length)', () => {
    // 100 bases, the annotation 90..100: the base 100 is no base of the sequence and does not come round to base 0
    expect(clipToRange(90, 100, 0, 99, 100)).toEqual([{ from: 90, to: 100 }])
    expect(clipToRange(90, 100, 80, 99, 100)).toEqual([{ from: 10, to: 20 }])
  })

  it('gives clipToRange the same spans, without the ends', () => {
    for (let n = 1; n <= 8; n++)
      for (let as = 0; as < n; as++)
        for (let ae = 0; ae < n; ae++)
          for (let s = 0; s < n; s++)
            for (let e = 0; e < n; e++) {
              expect(clipToRange(as, ae, s, e, n)).toEqual(clipToRangeWithEnds(as, ae, s, e, n).map(({ from, to }) => ({ from, to })))
            }
  })
})
