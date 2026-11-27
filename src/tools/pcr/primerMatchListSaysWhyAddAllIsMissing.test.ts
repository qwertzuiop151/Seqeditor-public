// The list under the search field of the Manual PCR offers "Add all N matches" for 2 up to 400 matches (what one reaction holds). Over 400 the button is missing, and the list says so
// where it would stand. A large oligo list (some 2000 primers) gets there with a short search term.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PcrPrimer } from './inSilicoPcr'
import { MAX_REACTION_PRIMERS } from './pcrWorkbench'
import PrimerMatchList, { tooManyMatchesNote } from './PrimerMatchList'

const oligos = (n: number): PcrPrimer[] => Array.from({ length: n }, (_, i) => ({ name: `o${i}`, sequence: `ACGTACGTAC${'ACGT'[i % 4]}${'ACGT'[(i >> 2) % 4]}${'ACGT'[(i >> 4) % 4]}` }))
const render = (matches: PcrPrimer[], whyAll: string | null = null) =>
  renderToStaticMarkup(
    createElement(PrimerMatchList, { typed: [], whyTyped: null, onAddTyped: () => undefined, matches, matchingCount: matches.length, query: 'O', whyAll, onAddAll: () => undefined, whyPick: null, onPick: () => undefined }),
  )

describe('"Add all" and the sentence that stands for it', () => {
  it('the sentence names the number the reaction holds (control: that number is 400)', () => {
    expect(MAX_REACTION_PRIMERS).toBe(400)
    expect(tooManyMatchesNote).toBe('More than 400 matches; refine the search to add all of them.')
  })

  it('one match has no "Add all" and no sentence', () => {
    const html = render(oligos(1))
    expect(html).not.toContain('Add all')
    expect(html).not.toContain('More than')
  })

  it('from 2 up to 400 matches "Add all N matches" is offered and there is no sentence', () => {
    for (const n of [2, 40, 400]) {
      const html = render(oligos(n))
      expect(html, `${n} matches`).toContain(`+ Add all ${n} matches`)
      expect(html, `${n} matches`).not.toContain('More than')
    }
  })

  it('over 400 matches the button is missing and the sentence stands in its place, above the rows', () => {
    const html = render(oligos(401))
    expect(html).not.toContain('Add all')
    expect(html).toContain(tooManyMatchesNote)
    expect(html.indexOf(tooManyMatchesNote)).toBeLessThan(html.indexOf('+ o0'))
    // the rows listed one by one are the first 40, and the list says how many more there are
    expect(html).toContain('…361 more; refine the search')
    expect((html.match(/\+ o\d+/g) ?? []).length).toBe(40)
  })

  it('a button that cannot add (the reaction is too full) is disabled with the reason', () => {
    const html = render(oligos(5), 'The reaction holds at most 400 primers. It holds 399; 5 more would exceed that.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*title="The reaction holds at most 400 primers\. It holds 399; 5 more would exceed that\."[^>]*>/)
  })
})
