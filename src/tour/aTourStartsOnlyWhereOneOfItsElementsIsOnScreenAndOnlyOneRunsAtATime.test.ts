// Tour prototype (08.12.2026): starting and ending a tour. A fake scope stands in for a window: it answers the query for `data-tour` with the elements it
// "has", each with or without a box (an element that is not drawn has no client rects).
import { afterEach, describe, expect, it } from 'vitest'
import { endTour, findAnchor, getActiveTour, startTour, subscribeTour } from './tourController'
import { SETTLE_CAP_MS, SETTLE_MS, anchorPrefixOf, availableSteps, offersSkip, primaryLabel, readyToStart, stepCounter } from './tourFlow'
import { hasSeen, resetSeen } from './tourStore'
import type { TourDef } from './tourTypes'

const def: TourDef = {
  id: 'sample',
  steps: [
    { anchor: 'sample-one', title: 'One', text: 'The first element.' },
    { anchor: 'sample-two', title: 'Two', text: 'The second element.' },
    { anchor: 'sample-three', title: 'Three', text: 'The third element.' },
  ],
}

/** The anchors given are on screen (they have a box); `hidden` are in the page without one. */
const scopeWith = (drawn: string[], hidden: string[] = []): ParentNode =>
  ({
    querySelectorAll: (selector: string) => {
      const name = /data-tour="([^"]+)"/.exec(selector)?.[1] ?? ''
      return drawn.includes(name) ? [{ getClientRects: () => [{}] }] : hidden.includes(name) ? [{ getClientRects: () => [] }] : []
    },
  }) as unknown as ParentNode

afterEach(() => {
  endTour()
  resetSeen(null)
})

describe('starting a tour', () => {
  it('does not start where none of its elements is on screen, and does not mark it as seen', () => {
    expect(startTour(def, scopeWith([], ['sample-one']))).toBe(false)
    expect(getActiveTour()).toBeNull()
    expect(hasSeen('sample', null)).toBe(false)
  })

  it('keeps the steps whose element is on screen, in their order, and marks the tour as seen at once', () => {
    expect(startTour(def, scopeWith(['sample-three', 'sample-one'], ['sample-two']))).toBe(true)
    expect(getActiveTour()?.steps.map((s) => s.anchor)).toEqual(['sample-one', 'sample-three'])
    expect(hasSeen('sample', null)).toBe(true)
  })

  it('does not start a second tour while one runs, and tells its watchers when one starts and ends', () => {
    let calls = 0
    const off = subscribeTour(() => calls++)
    expect(startTour(def, scopeWith(['sample-one']))).toBe(true)
    expect(startTour(def, scopeWith(['sample-one', 'sample-two']))).toBe(false)
    expect(getActiveTour()?.steps).toHaveLength(1)
    endTour()
    expect(getActiveTour()).toBeNull()
    expect(calls).toBe(2)
    off()
    endTour()
    expect(calls).toBe(2)
  })

  it('finds an element only when it has a box', () => {
    expect(findAnchor(scopeWith(['sample-one']), 'sample-one')).not.toBeNull()
    expect(findAnchor(scopeWith([], ['sample-one']), 'sample-one')).toBeNull()
    expect(findAnchor(scopeWith([]), 'sample-one')).toBeNull()
  })
})

describe('the words of a run', () => {
  it('count the steps, offer Skip tour until the last, and read Done at the last', () => {
    expect(stepCounter(1, 5)).toBe('2 of 5')
    expect([0, 1, 2].map((i) => offersSkip(i, 3))).toEqual([true, true, false])
    expect([0, 1, 2].map((i) => primaryLabel(i, 3))).toEqual(['Next', 'Next', 'Done'])
    expect(primaryLabel(0, 1)).toBe('Done')
  })

  it('leave out the steps that have no element', () => {
    expect(availableSteps(def.steps, (a) => a !== 'sample-two').map((s) => s.anchor)).toEqual(['sample-one', 'sample-three'])
  })
})

describe('when the tour of a module window starts', () => {
  const plain: TourDef = def
  const waiting: TourDef = { ...def, waitFor: { anchor: 'sample-three', upToMs: 4000 } }

  it('never before one of its elements is on screen', () => {
    expect(readyToStart(plain, [], 10_000, 10_000)).toBe(false)
    expect(readyToStart(waiting, [], 10_000, 10_000)).toBe(false)
  })

  it('once what is on screen has stopped changing, or after the longest wait where it keeps changing', () => {
    expect(readyToStart(plain, ['sample-one'], SETTLE_MS - 1, SETTLE_MS - 1)).toBe(false)
    expect(readyToStart(plain, ['sample-one'], SETTLE_MS, SETTLE_MS)).toBe(true)
    expect(readyToStart(plain, ['sample-one', 'sample-two'], 100, SETTLE_CAP_MS - 1)).toBe(false)
    expect(readyToStart(plain, ['sample-one', 'sample-two'], 100, SETTLE_CAP_MS)).toBe(true)
  })

  it('for a tour that waits for an element: when that element is there and has settled, or when its time is up', () => {
    expect(readyToStart(waiting, ['sample-one'], 2000, 2000)).toBe(false) // settled, but the awaited element has not come
    expect(readyToStart(waiting, ['sample-one'], 4000, 4000)).toBe(true) // its time is up: the steps that are there
    expect(readyToStart(waiting, ['sample-one', 'sample-three'], 100, 900)).toBe(false) // there, the rest of the window still arriving
    expect(readyToStart(waiting, ['sample-one', 'sample-three'], SETTLE_MS, 900)).toBe(true)
    expect(readyToStart(waiting, ['sample-one'], 0, 3999)).toBe(false)
  })

  it('names the anchors of a tour after its prefix, or its id', () => {
    expect(anchorPrefixOf(plain)).toBe('sample')
    expect(anchorPrefixOf({ ...plain, prefix: 'smp' })).toBe('smp')
  })
})
