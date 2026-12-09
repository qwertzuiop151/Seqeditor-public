// Tour prototype (08.12.2026, project rules): the card drawn once in a static render. It names the step and counts it, offers Skip tour as a normal
// button and Next as THE one blue button; at the last step the blue button reads Done and Skip tour is gone.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TOUR_LAYER_CLASS, TourCard } from './TourOverlay'
import type { CardPlacement } from './placeCard'
import type { TourStep } from './tourTypes'

const step: TourStep = { anchor: 'digest-mode', title: 'Suggested | Manual', text: 'Suggested ranks digests. Manual digests with chosen enzymes.' }
const below: CardPlacement = { left: 100, top: 200, side: 'below', arrowX: 80 }

const card = (index: number, total: number, placement = below) =>
  renderToStaticMarkup(createElement(TourCard, { step, index, total, placement, onNext: () => undefined, onSkip: () => undefined }))

describe('the card of a tour step', () => {
  it('names the step, says what the element does and counts the steps', () => {
    const html = card(1, 5)
    expect(html).toContain('Suggested | Manual')
    expect(html).toContain('Suggested ranks digests. Manual digests with chosen enzymes.')
    expect(html).toContain('2 of 5')
  })

  it('offers Skip tour as a normal button and Next as the one blue button', () => {
    const html = card(1, 5)
    expect(html).toMatch(/<button[^>]*class="bp3-button bp3-small"[^>]*>Skip tour<\/button>/)
    expect(html).toMatch(/<button[^>]*class="bp3-button bp3-small bp3-intent-primary"[^>]*>Next<\/button>/)
    expect(html.match(/bp3-intent-primary/g)).toHaveLength(1)
  })

  it('reads Done at the last step and then has no Skip tour', () => {
    const html = card(4, 5)
    expect(html).toMatch(/>Done<\/button>/)
    expect(html).not.toContain('Skip tour')
    expect(html).not.toContain('>Next<')
  })

  it('hangs in the dark theme of the app, so that its normal button has the dark look and not Blueprint’s light one', () => {
    expect(TOUR_LAYER_CLASS.split(' ')).toEqual(['app-tour', 'bp3-dark'])
  })

  it('shows one dot per step with the current one marked, and a pointer only above or below its element', () => {
    const html = card(2, 5)
    expect(html.match(/class="app-tour__dot( app-tour__dot--now)?"/g)).toHaveLength(5)
    expect(html.match(/app-tour__dot--now/g)).toHaveLength(1)
    expect(html).toContain('app-tour__arrow app-tour__arrow--below')
    expect(card(2, 5, { ...below, side: 'above' })).toContain('app-tour__arrow--above')
    expect(card(2, 5, { ...below, side: 'center' })).not.toContain('app-tour__arrow')
  })
})
