// issue #50 — the pure sliding-window GC computation and its per-column aggregation.
import { describe, it, expect } from 'vitest'
import { gcFraction, gcProfile, windowRangeAt } from './gcProfile'

describe('gcFraction', () => {
  it('counts G and C over the scorable bases', () => {
    expect(gcFraction('GCGC')).toBe(1)
    expect(gcFraction('ATAT')).toBe(0)
    expect(gcFraction('ATGC')).toBe(0.5)
  })

  it('is case-insensitive and treats U as T', () => {
    expect(gcFraction('gcAU')).toBe(0.5)
  })

  it('ignores ambiguity codes instead of scoring them as AT', () => {
    // NNNN would read as 0% GC if unknown bases counted; here only the GC pair is scorable.
    expect(gcFraction('GCNN')).toBe(1)
    expect(gcFraction('NNNN')).toBeNull()
  })
})

describe('gcProfile', () => {
  it('reports values at the CENTRE of the window', () => {
    // 10 A's then 10 G's, window 4, linear: the value climbs across the junction at base 10/11.
    const p = gcProfile('AAAAAAAAAAGGGGGGGGGG', 4, { circular: false })
    expect(p.bands[0].position).toBe(3) // window [1..4] -> centre 3
    expect(p.bands[0].mean).toBe(0)
    expect(p.bands[p.bands.length - 1].mean).toBe(1)
    expect(p.overall).toBe(0.5)
  })

  it('keeps only whole windows on a linear molecule', () => {
    expect(gcProfile('ATGCATGCAT', 4, { circular: false }).evaluated).toBe(10 - 4 + 1)
  })

  it('walks across the origin on a circular molecule', () => {
    // GC only at the very start and very end: a circular walk sees them as ONE GC-rich stretch,
    // so at least one window is all-GC. A linear walk never joins them.
    const seq = 'GG' + 'A'.repeat(16) + 'GG'
    const circ = gcProfile(seq, 4, { circular: true })
    const lin = gcProfile(seq, 4, { circular: false })
    expect(circ.max?.gc).toBe(1)
    expect(lin.max?.gc).toBeLessThan(1)
    expect(circ.evaluated).toBe(seq.length) // one window per base, wrapping
  })

  it('reports the extremes with their positions', () => {
    const p = gcProfile('AAAAGGGGAAAA', 4, { circular: false })
    expect(p.max?.gc).toBe(1)
    expect(p.max?.position).toBe(7) // window [5..8] -> centre 7
    expect(p.min?.gc).toBe(0)
  })

  it('EVALUATES EVERY WINDOW even when the plot has far fewer columns', () => {
    // The point of the aggregation: a long molecule plotted into 10 columns must still have looked
    // at all 1000-ish window positions, not one per column.
    const p = gcProfile('ATGC'.repeat(250), 20, { circular: false, columns: 10 })
    expect(p.bands.length).toBeLessThanOrEqual(10)
    expect(p.evaluated).toBe(1000 - 20 + 1)
  })

  it('keeps a NARROW dip visible after downsampling (the whole reason for min/max bands)', () => {
    // A single AT-only stretch the width of one window, inside an otherwise all-GC molecule,
    // squeezed into few columns: sampling one window per column would likely miss it entirely,
    // while the band's MINIMUM still reaches 0.
    const seq = 'GC'.repeat(500) + 'AT'.repeat(10) + 'GC'.repeat(500)
    const p = gcProfile(seq, 20, { circular: false, columns: 20 })
    expect(p.min?.gc).toBe(0)
    expect(Math.min(...p.bands.map((b) => b.min))).toBe(0)
    // …and the dip is local: the MEAN of most columns stays high.
    expect(Math.max(...p.bands.map((b) => b.max))).toBe(1)
  })

  it('a smaller window swings wider than a larger one over the same sequence', () => {
    // What the user asked for: switching 20 vs 50 must visibly change the picture, not be rounded
    // away by the plot. A short window follows local composition; a long one averages it out.
    const seq = ('GC'.repeat(15) + 'AT'.repeat(15)).repeat(20)
    const spread = (w: number) => {
      const p = gcProfile(seq, w, { circular: false, columns: 50 })
      return Math.max(...p.bands.map((b) => b.max)) - Math.min(...p.bands.map((b) => b.min))
    }
    expect(spread(20)).toBeGreaterThan(spread(100))
  })

  it('survives an empty sequence and a window longer than the molecule', () => {
    expect(gcProfile('', 25).bands).toEqual([])
    const p = gcProfile('ATGC', 25, { circular: false })
    expect(p.window).toBe(4)
    expect(p.bands.length).toBe(1)
  })
})

describe('windowRangeAt', () => {
  it('spans the window around the reported centre, 0-based inclusive', () => {
    expect(windowRangeAt(11, 20, 1000)).toEqual({ start: 0, end: 19 })
    expect(windowRangeAt(101, 20, 1000)).toEqual({ start: 90, end: 109 })
  })

  it('clamps at both ends rather than running off the molecule', () => {
    expect(windowRangeAt(1, 20, 30)).toEqual({ start: 0, end: 19 })
    expect(windowRangeAt(30, 20, 30)).toEqual({ start: 10, end: 29 })
  })
})

describe('a circular molecule: the column at the origin (whole-app review 22.11.2026)', () => {
  it('no band lies among windows it was not made from: the GC of the origin is not plotted mid-molecule', () => {
    // G-rich only around the origin: 30 G, 940 A, 30 G
    const seq = 'G'.repeat(30) + 'A'.repeat(940) + 'G'.repeat(30)
    const res = gcProfile(seq, 25, { circular: true, columns: 100 })
    const midMolecule = res.bands.filter((b) => b.position > 60 && b.position < 940)
    expect(midMolecule.length).toBeGreaterThan(50)
    expect(midMolecule.every((b) => b.max === 0)).toBe(true) // was: a band {mean 1} at position 798
    // no two bands at one position
    expect(new Set(res.bands.map((b) => b.position)).size).toBe(res.bands.length)
    // and the origin's GC is where the origin is
    expect(res.bands.filter((b) => b.max === 1).every((b) => b.position <= 30 || b.position >= 971)).toBe(true)
  })

  it('a linear molecule has exactly its columns, as before (control)', () => {
    const seq = 'G'.repeat(30) + 'A'.repeat(940) + 'G'.repeat(30)
    const res = gcProfile(seq, 25, { circular: false, columns: 100 })
    expect(res.bands.length).toBeLessThanOrEqual(100)
    for (let i = 1; i < res.bands.length; i++) expect(res.bands[i].position).toBeGreaterThan(res.bands[i - 1].position)
  })
})
