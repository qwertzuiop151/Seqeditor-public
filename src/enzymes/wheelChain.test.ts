// Which element a wheel turn belongs to, per event: the view while it can still move that way, the page when it cannot.
import { describe, expect, it } from 'vitest'
import { atScrollEnd, wheelPixels } from './wheelChain'

const box = (scrollTop: number, clientHeight = 300, scrollHeight = 1000) => ({ scrollTop, clientHeight, scrollHeight })

describe('atScrollEnd', () => {
  it('is false in the middle, for either direction: the view scrolls itself', () => {
    expect(atScrollEnd(box(200), 100)).toBe(false)
    expect(atScrollEnd(box(200), -100)).toBe(false)
  })

  it('is true at the top for a turn up, and at the bottom for a turn down; the other way the view can still move', () => {
    expect(atScrollEnd(box(0), -100)).toBe(true)
    expect(atScrollEnd(box(0), 100)).toBe(false)
    expect(atScrollEnd(box(700), 100)).toBe(true) // 700 + 300 = 1000
    expect(atScrollEnd(box(700), -100)).toBe(false)
  })

  it('tolerates a fractional position at the end (a zoomed display)', () => {
    expect(atScrollEnd(box(699.4), 100)).toBe(true)
    expect(atScrollEnd(box(0.6), -100)).toBe(true)
    expect(atScrollEnd(box(697), 100)).toBe(false)
  })

  it('is true when there is nothing to scroll, so the turn goes to the page at once', () => {
    expect(atScrollEnd(box(0, 300, 300), 100)).toBe(true)
    expect(atScrollEnd(box(0, 300, 300), -100)).toBe(true)
  })

  it('is false for a turn with no vertical movement', () => {
    expect(atScrollEnd(box(0), 0)).toBe(false)
  })

  it('changes its answer in the middle of ONE gesture: the per-event decision this exists for', () => {
    // a gesture of 6 turns of 100 px down a 700 px range from 300: the view takes the first four and the page gets the rest, with no pause between
    let top = 300
    const owner: string[] = []
    for (let i = 0; i < 6; i++) {
      if (atScrollEnd(box(top), 100)) owner.push('page')
      else {
        owner.push('view')
        top = Math.min(700, top + 100)
      }
    }
    expect(owner).toEqual(['view', 'view', 'view', 'view', 'page', 'page'])
  })
})

describe('wheelPixels', () => {
  it('reads pixels, lines and pages', () => {
    expect(wheelPixels({ deltaY: 100, deltaMode: 0 }, 300)).toBe(100)
    expect(wheelPixels({ deltaY: 3, deltaMode: 1 }, 300)).toBe(48)
    expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 300)).toBe(300)
  })
})
