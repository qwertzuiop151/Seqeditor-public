// Golden Gate cut layout: a recognition site is counted in the fragment that it STARTS in. A site that begins exactly where the cut of the site before it falls (the first base after the
// fragment that this cut ends) belongs to the fragment that begins there, never to the one that ends there. Found by the mutation test of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs):
// the extent test `inExtent` taken one base wider changed no test and no check of the end-to-end gate. Every expected position below follows from where the sites are put (a forward BsaI site
// GGTCTC cuts the top strand 7 bases from the first base of the site, the bottom strand 11), never from the layout under test.
import { describe, expect, it } from 'vitest'
import { cutLayout, cutPointsOf } from './assemble'
import { BSAI, filler } from './syntheticParts'

const LEFT = filler(300, 61)
const RIGHT = filler(300, 62)
// two forward sites one base apart: the first begins at 300 and cuts the top strand at 307, which is the base where the second begins; the second cuts at 314
const tandem = LEFT + 'GGTCTC' + 'A' + 'GGTCTC' + 'A' + RIGHT

describe('a site that begins at the base where the cut of the site before it falls', () => {
  it('is the arrangement that was built (control): two cuts, the second site beginning at the first top cut', () => {
    const cuts = cutPointsOf(tandem.toUpperCase(), true, BSAI).cuts
    expect(cuts.map((c) => [c.top, c.bottom, c.siteStart])).toEqual([
      [307, 311, 300],
      [314, 318, 307],
    ])
  })

  it('is a site of the fragment that begins there: each of the two fragments holds the one site that lies in it', () => {
    const layout = cutLayout(tandem, true, BSAI)
    expect(layout.sites).toBe(2)
    // the short piece 307 to 313 (7 bases) holds the site that begins at 307; the long piece, from 314 round the circle to 307, holds the site at 300 and NOT the one at 307
    expect(layout.spans.map((s) => [s.topStart, s.topLen, s.siteCount])).toEqual([
      [307, 7, 1],
      [314, tandem.length - 7, 1],
    ])
    expect(layout.spans.reduce((sum, s) => sum + s.siteCount, 0)).toBe(layout.sites)
  })
})
