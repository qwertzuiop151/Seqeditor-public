// The list under the search field of the Manual PCR (PrimerMatchList) prints the length of every primer it offers in BASES, the way the reaction list does (a table cell may carry the 5'-...-3'
// notation or blocks of ten, which are no bases), names the reason when it has nothing to offer, and disables an entry with the reason when the reaction cannot take it. The first two were pinned only
// for the reaction list (reactionOfTheManualPcrView.test.ts); the entries of this list, the typed primer's, and its messages were read by no test. The component is rendered as it is, from its props.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PcrPrimer } from './inSilicoPcr'
import PrimerMatchList from './PrimerMatchList'

const BASES = 'GATTACAGATTACAGATTACAGAT' // 24 nt
const notation: PcrPrimer = { name: 'oNotation', sequence: `5'-${BASES}-3'` }
const blocks: PcrPrimer = { name: 'oBlocks', sequence: `${BASES.slice(0, 10)} ${BASES.slice(10, 20)} ${BASES.slice(20)}` }
const plain: PcrPrimer = { name: 'oPlain', sequence: BASES.slice(0, 18) }

type Props = Parameters<typeof PrimerMatchList>[0]
const render = (over: Partial<Props>) =>
  renderToStaticMarkup(
    createElement(PrimerMatchList, { typed: [], whyTyped: null, onAddTyped: () => undefined, matches: [], matchingCount: 0, query: 'q', whyAll: null, onAddAll: () => undefined, whyPick: null, onPick: () => undefined, ...over }),
  )
/** The entries (buttons) of the list as text. */
const entries = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'))

describe('the length an entry prints', () => {
  it('is the number of bases of the oligo, whatever its cell looks like', () => {
    const html = render({ matches: [notation, blocks, plain], matchingCount: 3 })
    expect(entries(html)).toEqual(['|+ Add all 3 matches|', '|+ oNotation|24 nt|', '|+ oBlocks|24 nt|', '|+ oPlain|18 nt|'])
  })

  it('is, for the primer that was typed, the number of its bases', () => {
    expect(entries(render({ typed: [notation] }))).toEqual(['|+ Add as primer|24 nt|'])
  })

  it('is left out for several typed primers, which are offered together and counted', () => {
    expect(entries(render({ typed: [notation, blocks] }))).toEqual(['|+ Add as primers (2)|']) // no length after the label
  })
})

describe('when there is nothing to offer', () => {
  it('a search that finds no oligo says so, naming what was searched', () => {
    const html = render({ matches: [], matchingCount: 0, query: 'oZz' })
    expect(html).toContain('No primer matches “oZz”.')
    expect(html).not.toContain('already in the reaction')
  })

  it('a search whose oligos are all in the reaction says that, not that nothing matches', () => {
    const html = render({ matches: [], matchingCount: 2, query: 'o' })
    expect(html).toContain('Every primer matching “o” is already in the reaction.')
    expect(html).not.toContain('No primer matches')
  })

  it('a typed primer is the answer: neither line is printed beside it', () => {
    const html = render({ typed: [plain], matches: [], matchingCount: 0 })
    expect(html).not.toContain('No primer matches')
    expect(html).not.toContain('already in the reaction')
  })
})

describe('an entry the reaction cannot take', () => {
  const reason = 'The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.'
  const attrs = (html: string, start: string) => {
    const tag = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].find((m) => m[2].replace(/<[^>]+>/g, '').startsWith(start))![1]
    return { disabled: /\bdisabled=""/.test(tag), title: /title="([^"]*)"/.exec(tag)?.[1] }
  }

  it('is disabled with the reason as its tooltip: the typed primer, an oligo, and "Add all"', () => {
    const html = render({ typed: [plain], whyTyped: reason, matches: [notation, blocks], matchingCount: 2, whyAll: 'all of them: no room', whyPick: reason })
    expect(attrs(html, '+ Add as primer')).toEqual({ disabled: true, title: reason })
    expect(attrs(html, '+ Add all')).toEqual({ disabled: true, title: 'all of them: no room' })
    expect(attrs(html, '+ oNotation')).toEqual({ disabled: true, title: reason })
    expect(attrs(html, '+ oBlocks')).toEqual({ disabled: true, title: reason })
  })

  it('is enabled otherwise, and an oligo’s tooltip is its sequence as written', () => {
    const html = render({ typed: [plain], matches: [notation, blocks], matchingCount: 2 })
    expect(attrs(html, '+ Add as primer')).toEqual({ disabled: false, title: undefined })
    expect(attrs(html, '+ Add all')).toEqual({ disabled: false, title: undefined })
    expect(attrs(html, '+ oNotation')).toEqual({ disabled: false, title: `5&#x27;-${BASES}-3&#x27;` })
    expect(attrs(html, '+ oBlocks')).toEqual({ disabled: false, title: blocks.sequence })
  })
})
