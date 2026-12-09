// Tour prototype (08.12.2026, variant A): where the card of a step stands. Pure numbers, no window.
import { describe, expect, it } from 'vitest'
import { holePath, placeCard } from './placeCard'

describe('the dimming layer of a tour step', () => {
  it('has a rounded hole over its element, grown by the padding, in whole pixels', () => {
    expect(holePath({ w: 100, h: 50 }, { x: 20, y: 10, w: 30, h: 20 }, 6, 6)).toBe(
      // the box (20, 10, 30 x 20) grown by 6 is (14, 4, 42 x 32): corners of radius 6 start at x 20 and 50, y 10 and 30
      'M0 0H100V50H0Z' + 'M20 4H50A6 6 0 0 1 56 10V30A6 6 0 0 1 50 36H20A6 6 0 0 1 14 30V10A6 6 0 0 1 20 4Z',
    )
    expect(holePath({ w: 100.4, h: 50.4 }, { x: 20.4, y: 10.4, w: 30.4, h: 20.4 }, 6, 6)).toBe(holePath({ w: 100, h: 50 }, { x: 20, y: 10, w: 30, h: 20 }, 6, 6))
  })

  it('keeps the same commands for every box, so that the layer can slide from one hole to the next', () => {
    const shape = (p: string) => p.replace(/[-0-9.]+/g, '#')
    expect(shape(holePath({ w: 1000, h: 800 }, { x: 5, y: 5, w: 10, h: 10 }))).toBe(shape(holePath({ w: 2194, h: 1234 }, { x: 500, y: 300, w: 900, h: 400 })))
  })

  it('lets a hole reach over the edge of the window (a bar at its top edge)', () => {
    // grown by 6 the box starts at (-6, -4): outside the window on two sides, and the path says so
    expect(holePath({ w: 100, h: 50 }, { x: 0, y: 2, w: 40, h: 40 }, 6, 6)).toContain('M0 -4H40A6 6 0 0 1 46 2')
  })
})

const view = { w: 1000, h: 800 }
const card = { w: 380, h: 150 }

describe('the card of a tour step', () => {
  it('stands under its element where there is room, with its pointer under the middle of the element', () => {
    const p = placeCard({ x: 400, y: 100, w: 200, h: 30 }, card, view)
    expect(p.side).toBe('below')
    expect(p.top).toBe(100 + 30 + 16)
    expect(p.left).toBe(500 - 190) // centred on the element
    expect(p.arrowX).toBe(190)
  })

  it('stands over its element when there is no room under it', () => {
    const p = placeCard({ x: 400, y: 700, w: 100, h: 30 }, card, view)
    expect(p.side).toBe('above')
    expect(p.top).toBe(700 - 16 - 150)
  })

  it('stands beside its element when it is too tall for either', () => {
    const p = placeCard({ x: 10, y: 100, w: 200, h: 690 }, card, view)
    expect(p.side).toBe('right')
    expect(p.left).toBe(10 + 200 + 16)
    expect(p.top).toBeGreaterThanOrEqual(12)
    expect(p.top + card.h).toBeLessThanOrEqual(view.h - 12)
  })

  it('stands on the left of its element when only the left has room', () => {
    const p = placeCard({ x: 700, y: 100, w: 290, h: 690 }, card, view)
    expect(p.side).toBe('left')
    expect(p.left).toBe(700 - 16 - 380)
  })

  it('stands in the middle of the window when its element fills it', () => {
    const p = placeCard({ x: 0, y: 0, w: 1000, h: 800 }, card, view)
    expect(p.side).toBe('center')
    expect(p.left).toBe((1000 - 380) / 2)
    expect(p.top).toBe((800 - 150) / 2)
  })

  it('never leaves the window sideways, and keeps its pointer on the card', () => {
    const atLeft = placeCard({ x: 0, y: 100, w: 20, h: 20 }, card, view)
    expect(atLeft.left).toBe(12)
    expect(atLeft.arrowX).toBe(22)
    const atRight = placeCard({ x: 980, y: 100, w: 20, h: 20 }, card, view)
    expect(atRight.left).toBe(1000 - 380 - 12)
    expect(atRight.arrowX).toBe(380 - 22)
  })
})
