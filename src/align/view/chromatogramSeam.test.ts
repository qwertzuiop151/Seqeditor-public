// issue #146 — a read cut at the origin is two runs in the read's own order. Interpolating sample
// -> x straight across the seam drew the samples between the runs as one peak stretched over the
// whole construct (pDC131_II: "one peak that's like 1000 bp wide"). No drawn segment may jump
// further than a few columns.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import AlignedChromatogram from './AlignedChromatogram'

const N = 60, PITCH = 10, CH = 8
const len = N * PITCH + 10
const wave = (phase: number) => Array.from({ length: len }, (_, i) => Math.max(0, 100 - Math.abs(((i - 5) % (PITCH * 4)) - phase * PITCH) * 20))
const trace = { A: wave(0), C: wave(1), G: wave(2), T: wave(3), peaks: Array.from({ length: N }, (_, i) => 5 + i * PITCH) }

function maxJump(markup: string): number {
  let worst = 0
  for (const m of markup.matchAll(/points="([^"]*)"/g)) {
    const xs = m[1].trim().split(' ').map((p) => Number(p.split(',')[0]))
    for (let i = 1; i < xs.length; i++) worst = Math.max(worst, Math.abs(xs[i] - xs[i - 1]))
  }
  return worst
}

describe('chromatogram at the origin seam', () => {
  it('draws no segment across the seam of an origin-cut read', () => {
    // Displayed bases 0..29 are read bases 29..0, then 59..30: the reversed-and-cut shape of pDC131_II.
    const baseIndices = [...Array.from({ length: 30 }, (_, k) => 29 - k), ...Array.from({ length: 30 }, (_, k) => 59 - k)]
    const markup = renderToStaticMarkup(createElement(AlignedChromatogram, {
      trace, alignedSeq: 'A'.repeat(N), chPx: CH, baseIndices, isReversed: true, showTrimmed: false,
    }))
    expect(maxJump(markup)).toBeLessThan(3 * CH)
  })

  // issue #202 — two neighbouring bases of a read can stand far apart in the alignment (a deletion in the
  // clone, columns another read inserted). The samples between their peaks were stretched over all of
  // those columns: one flat line per channel across the 1,590 columns of a deletion in pDK590.
  it('draws no segment across a long stretch of gap columns inside a read', () => {
    const GAP = 500
    const markup = renderToStaticMarkup(createElement(AlignedChromatogram, {
      trace, alignedSeq: 'A'.repeat(30) + '-'.repeat(GAP) + 'A'.repeat(30), chPx: CH,
      baseIndices: Array.from({ length: N }, (_, k) => k), isReversed: false, showTrimmed: false,
    }))
    expect(maxJump(markup)).toBeLessThan(3 * CH)
    // and nothing is drawn inside the gap beyond half a column pitch on either side of it
    const gapFrom = 30 * CH + CH, gapTo = (30 + GAP) * CH - CH
    const inside = [...markup.matchAll(/points="([^"]*)"/g)].flatMap((m) => m[1].trim().split(' ').map((p) => Number(p.split(',')[0]))).filter((x) => x > gapFrom && x < gapTo)
    expect(inside).toEqual([])
  })

  it('still stretches the trace over a deletion of one or two columns (no break for a point deletion)', () => {
    const markup = renderToStaticMarkup(createElement(AlignedChromatogram, {
      trace, alignedSeq: 'A'.repeat(30) + '--' + 'A'.repeat(30), chPx: CH,
      baseIndices: Array.from({ length: N }, (_, k) => k), isReversed: false, showTrimmed: false,
    }))
    const xs = [...markup.matchAll(/points="([^"]*)"/g)].flatMap((m) => m[1].trim().split(' ').map((p) => Number(p.split(',')[0])))
    const inGap = xs.filter((x) => x > 30 * CH && x < 32 * CH)
    expect(inGap.length).toBeGreaterThan(0)
  })

  it('a read without a seam is still drawn as one continuous trace (control)', () => {
    const markup = renderToStaticMarkup(createElement(AlignedChromatogram, {
      trace, alignedSeq: 'A'.repeat(N), chPx: CH, baseIndices: Array.from({ length: N }, (_, k) => k), isReversed: false, showTrimmed: false,
    }))
    expect(maxJump(markup)).toBeLessThan(3 * CH)
    expect((markup.match(/<polyline/g) ?? []).length).toBeGreaterThan(0)
  })
})
