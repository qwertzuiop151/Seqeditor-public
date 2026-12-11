// The band-brightness rule, pinned as arithmetic rather than as a look.
//
// "A fragment twice as long is twice as bright" is a statement about the stain binding along the
// DNA, and it is the whole reason the bands are drawn the way they are. It is easy to lose to a
// later tweak — a curve "so the small ones show up", a per-lane normalisation — and neither would
// look wrong on screen, which is exactly why it is measured here instead of judged there.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import VirtualGel, { wrapLabel } from './VirtualGel'
import { MIN_BAND_OPACITY, bandOpacity } from './comparator'

describe('bandOpacity', () => {
  it('is proportional to length: twice as long is twice as bright', () => {
    expect(bandOpacity(4000, 8000)).toBeCloseTo(2 * bandOpacity(2000, 8000), 10)
    expect(bandOpacity(8000, 8000)).toBeCloseTo(2 * bandOpacity(4000, 8000), 10)
    expect(bandOpacity(3000, 8000)).toBeCloseTo(3 * (1000 / 8000), 10) // and three times as long, three times as bright
  })

  it('states WHERE proportionality stops, rather than hiding it', () => {
    // The floor is not decoration: below 18% of the brightest band the ratio is deliberately no
    // longer honoured, because the alternative is an invisible band. Writing the first version of
    // the test above with 1000 vs 2000 bp against an 8 kb reference walked straight into it — 1000
    // is 12.5%, so it was already sitting on the floor and the doubling failed. Better to name the
    // boundary than to pick numbers that avoid it.
    const ref = 8000
    const onFloor = ref * MIN_BAND_OPACITY * 0.5 // comfortably under the floor
    const aboveFloor = ref * MIN_BAND_OPACITY * 2
    expect(bandOpacity(onFloor, ref)).toBe(MIN_BAND_OPACITY)
    expect(bandOpacity(onFloor * 2, ref)).toBe(MIN_BAND_OPACITY) // still floored: NOT twice as bright
    expect(bandOpacity(aboveFloor, ref)).toBeCloseTo(aboveFloor / ref, 10) // proportional again
  })

  it('gives the biggest fragment on the gel full brightness', () => {
    expect(bandOpacity(8000, 8000)).toBe(1)
  })

  it('never exceeds full brightness, even if a caller passes a smaller reference', () => {
    expect(bandOpacity(9000, 8000)).toBe(1)
  })

  it('keeps the faintest band visible rather than letting it fade out', () => {
    // 100 bp against 10 kb is 1% — strict proportionality would draw nothing at all, and a band that
    // is drawn must be seen or the picture claims the fragment is absent.
    expect(bandOpacity(100, 10000)).toBe(MIN_BAND_OPACITY)
    expect(MIN_BAND_OPACITY).toBeGreaterThan(0.1)
  })

  it('applies the floor only where proportionality would fall below it', () => {
    // Just above the floor the true ratio must survive untouched — a floor that rounded its
    // neighbourhood up would flatten the bottom of every gel.
    const bp = Math.ceil(MIN_BAND_OPACITY * 8000) + 100
    expect(bandOpacity(bp, 8000)).toBeCloseTo(bp / 8000, 10)
  })

  it('falls back to full brightness when there is no reference at all', () => {
    // An empty gel: no fragments, so nothing to scale against. Better a visible band than a
    // division by zero rendering as nothing.
    expect(bandOpacity(500, 0)).toBe(1)
  })
})

/**
 * THE RULE AS IT REACHES THE SCREEN, not just as arithmetic.
 *
 * `bandOpacity` being right is not the same as the gel drawing it — the value has to be handed to
 * the right attribute of the right rectangle. Rendering the real component to static markup checks
 * that without a browser and without a window on anyone's screen, which is the only reason it can
 * sit in the ordinary test run.
 */
describe('the gel as rendered', () => {
  const markup = () =>
    renderToStaticMarkup(
      createElement(VirtualGel, {
        lanes: [
          { label: 'EcoRI', fragments: [4000, 2000, 400] },
          { label: 'BamHI', fragments: [3000, 1500] },
        ],
        seqLen: 6400,
      }),
    )

  it('draws every band white — no band carries a colour of its own', () => {
    const fills = [...markup().matchAll(/<rect[^>]*fill="([^"]+)"/g)].map((m) => m[1])
    expect(fills.length).toBeGreaterThan(5)
    expect([...new Set(fills)]).toEqual(['#ffffff'])
  })

  it("scales a band's opacity with its length", () => {
    const html = markup()
    // SAMPLE bands only: `width="60"` is what tells them from the ladder's rungs (52 and 56). The
    // first version of this matched on the title alone and read the LADDER's 4000 bp rung, which
    // reports 0.5 — the ladder is loaded to its own recipe and is deliberately NOT length-scaled.
    const opacityOf = (bp: number) => {
      const m = html.match(new RegExp(`<rect[^>]*width="60"[^>]*opacity="([0-9.]+)"[^>]*><title>${bp} bp`))
      return m ? Number(m[1]) : null
    }
    expect(opacityOf(4000)).toBe(1) // the biggest fragment on the gel sets the exposure
    expect(opacityOf(2000)).toBeCloseTo(0.5, 6) // half as long, half as bright
    expect(opacityOf(400)).toBe(MIN_BAND_OPACITY) // a tenth as long would vanish; the floor holds it
  })

  it('leaves the ladder out of the length scaling', () => {
    // A ladder rung is not cut from the sample: its mass comes from how the ladder was made, and two
    // rungs are deliberately heavier so you can count from them. Scaling those by length would
    // rewrite a physical property of the reagent.
    const html = markup()
    const rung = (bp: number) => html.match(new RegExp(`<rect[^>]*width="5[26]"[^>]*opacity="([0-9.]+)"[^>]*><title>${bp} bp`))
    expect(Number(rung(3000)![1])).toBe(0.95) // reference band, heavier on a real ladder
    expect(Number(rung(4000)![1])).toBe(0.5) // an ordinary rung, though it is LONGER than 3000
  })

  it('draws the lab ladder in full: GeneRuler 1 kb, 250 to 10 000 bp, references at 6, 3 and 1 kb', () => {
    // It used to be cut at 1.5x the construct length, so a 4.5 kb plasmid got a ladder ending at
    // 6000 and the 6 kb reference band was drawn like any other rung (2026-10-11).
    const html = renderToStaticMarkup(createElement(VirtualGel, { lanes: [{ label: 'X', fragments: [500, 1200] }], seqLen: 1700 }))
    // Ladder rungs only (width 52/56); the sample bands carry "<n> bp" titles as well.
    const rungs = [...html.matchAll(/<rect[^>]*width="5[26]"[^>]*><title>(\d+) bp( \(reference band\))?<\/title>/g)]
    expect(rungs.map((m) => Number(m[1]))).toEqual([10000, 8000, 6000, 5000, 4000, 3500, 3000, 2500, 2000, 1500, 1000, 750, 500, 250])
    expect(rungs.filter((m) => m[2]).map((m) => Number(m[1]))).toEqual([6000, 3000, 1000])
  })

  it('singles out NOTHING — the gel is homogeneous and has no way to be told otherwise', () => {
    // INVERTED ASSERTION. For about twenty minutes an off-target PCR band got an
    // amber arrowhead beside it, and this test required the arrowhead. The idea was removed: a
    // second band IS the finding, and pointing at the only band that could be meant adds nothing.
    // The requirement turned round, so the assertion turned round with it rather than being deleted
    // — otherwise the next reader re-adds the marker as an improvement.
    const html = markup()
    expect(html).not.toMatch(/#E8A33D/i) // no amber anywhere in the picture
    // Stated as the SET OF SHAPES the gel is allowed to be made of, rather than as a list of
    // forbidden colours: a future marker would most likely arrive as a new element (a path, a
    // circle, a marker), and a colour blacklist would not see it.
    const tags = new Set([...markup().matchAll(/<([a-z]+)[\s>]/g)].map((m) => m[1]))
    expect([...tags].sort()).toEqual(['div', 'g', 'line', 'rect', 'svg', 'text', 'title', 'tspan'])
  })
})

describe('fragment lists in the digest windows', () => {
  it('list the bands largest first, as they stand on the gel from the well down', async () => {
    const { bandsLargestFirst } = await import('./gelModel')
    const frags = [120, 3446, 911]
    expect(bandsLargestFirst(frags)).toEqual([3446, 911, 120])
    expect(frags).toEqual([120, 3446, 911]) // a copy; the model keeps its own order
  })
})

describe('lane labels', () => {
  it('keep an enzyme combination breaking at its plus signs, as before', () => {
    expect(wrapLabel('EcoRI')).toEqual(['EcoRI'])
    expect(wrapLabel('BamHI + EcoRI')).toEqual(['BamHI + EcoRI']) // fits one line
    expect(wrapLabel('BamHI + EcoRI + HindIII')).toEqual(['BamHI + EcoRI +', 'HindIII'])
    expect(wrapLabel('Primer 1 + Primer 2')).toEqual(['Primer 1 +', 'Primer 2'])
  })

  it('break the name of a part at its spaces: a lane is 96 px wide and its neighbour begins right there', () => {
    // "CaMV 35S promoter" (17 characters) was one line and ran into the label of the next lane
    expect(wrapLabel('CaMV 35S promoter')).toEqual(['CaMV 35S', 'promoter'])
    expect(wrapLabel('mitochondrial presequence')).toEqual(['mitochondrial', 'presequence'])
    for (const l of ['CaMV 35S promoter', 'enhanced GFP with monomerizing A206K', 'AccEBI (BamHI #505) + EcoRI']) {
      for (const line of wrapLabel(l)) expect(line.length).toBeLessThanOrEqual(15)
    }
  })

  it('stop at three lines with an ellipsis, and cut a single word wider than a lane', () => {
    const long = wrapLabel('enhanced GFP with monomerizing A206K fusion protein, variant 12')
    expect(long).toHaveLength(3)
    expect(long[2].endsWith('…')).toBe(true)
    expect(wrapLabel('Pseudomonas-aeruginosa-stability-protein')).toEqual(['Pseudomonas-ae…'])
  })

  it('carry the whole label as the tooltip of the lane', () => {
    const html = renderToStaticMarkup(createElement(VirtualGel, { lanes: [{ label: 'CaMV 35S promoter', fragments: [861] }], seqLen: 4000 }))
    expect(html).toContain('<title>CaMV 35S promoter</title>')
  })

  it('keeps the gel height constant when minLabelLines reserves room for taller labels', () => {
    const oneLine = renderToStaticMarkup(createElement(VirtualGel, { lanes: [{ label: 'Alw44I #563', fragments: [2657] }], seqLen: 4400, minLabelLines: 2 }))
    const twoLine = renderToStaticMarkup(createElement(VirtualGel, { lanes: [{ label: 'BspTI #601 + LguI #581', fragments: [2981] }], seqLen: 4400, minLabelLines: 2 }))
    const heightOf = (html: string) => Number(html.match(/<svg[^>]*height="(\d+)"/)?.[1] ?? 0)
    expect(heightOf(oneLine)).toBeGreaterThan(0)
    expect(heightOf(oneLine)).toBe(heightOf(twoLine))
  })
})
