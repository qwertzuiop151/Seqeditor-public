// Whether a piece of an annotation that a part cut off says "continues" at its left and at its right end (whole-app review stage 2, package 6: cc1b-08). A feature over the whole circle and a part that holds the
// feature's own start strictly inside it: the piece begins in the middle of the feature and ends in the middle of it, but the piece said "continues past its left end" only ("<name", "past its left end"), because
// the offset of the piece's end was counted past the feature's own length without wrapping.
import { describe, expect, it } from 'vitest'
import { annotationsInRange } from './partAnnotations'

const feat = (start: number, end: number) => ({ features: { f: { id: 'f', name: 'f', type: 'CDS', start, end, strand: 1, notes: {} } }, primers: {} })

describe('the pieces of an annotation a part cuts off', () => {
  it('a feature over the whole 3000 bp circle and a part of 400 bp across the origin: cut at both ends', () => {
    const [piece] = annotationsInRange(feat(0, 2999), { start: 2800, end: 199 }, 3000)
    expect(piece.start).toBe(0)
    expect(piece.end).toBe(399)
    expect(piece.clippedStart).toBe(true)
    expect(piece.clippedEnd).toBe(true)
  })

  // The truth, from the coordinates of the circle and nothing else: a piece that holds every base of the feature is whole; any other begins at the feature's first base, or it does not, and ends at
  // the feature's last base, or it does not. Every feature (start and end of a circle of L bases, across the origin too) against every part (every range of the circle, across the origin too).
  it('every feature of a circle of 12 bases against every part of it: the signs say what the coordinates say', () => {
    const L = 12
    let pieces = 0
    const wrong: string[] = []
    for (let fs = 0; fs < L; fs++) {
      for (let fe = 0; fe < L; fe++) {
        for (let rs = 0; rs < L; rs++) {
          for (let re = 0; re < L; re++) {
            for (const p of annotationsInRange(feat(fs, fe), { start: rs, end: re }, L)) {
              pieces++
              const at = (i: number) => (rs + i) % L
              const extent = fe >= fs ? fe - fs + 1 : L - fs + fe + 1
              const holdsAll = p.end - p.start + 1 === extent
              const startsAtFeatureStart = holdsAll || at(p.start) === fs
              const endsAtFeatureEnd = holdsAll || at(p.end) === fe
              if (!!p.clippedStart !== !startsAtFeatureStart || !!p.clippedEnd !== !endsAtFeatureEnd) {
                wrong.push(`feature ${fs}..${fe}, part ${rs}..${re}: piece ${p.start}..${p.end} says ${p.clippedStart ? 'cut' : 'whole'} at the start and ${p.clippedEnd ? 'cut' : 'whole'} at the end`)
              }
            }
          }
        }
      }
    }
    expect(pieces).toBeGreaterThan(10000)
    expect(wrong.slice(0, 5)).toEqual([])
  })
})
