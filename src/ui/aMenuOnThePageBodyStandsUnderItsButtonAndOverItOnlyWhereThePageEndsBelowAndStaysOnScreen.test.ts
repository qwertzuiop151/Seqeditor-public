// A menu that stands on the page body (the oligo-lists button, the "Add to" button of a result row) is put under its button; over it only where it does not fit under it and does fit over it;
// kept on screen at the sides (the one placement). The numbers are worked out by hand: the gap between button and menu is 4 px, the margin to the edge of the window 8 px.
import { describe, expect, it } from 'vitest'
import { menuPlace } from './useMenuUnderButton'

// a button 100 to 220 wide, 30 high; the window is 1000 wide and 600 high
const button = (top: number) => ({ left: 100, top, bottom: top + 30 })

describe('the place of a menu', () => {
  it('is under the button, 4 px below it, at its left edge', () => {
    expect(menuPlace(button(100), 200, 150, 1000, 600)).toEqual({ top: 134, left: 100 })
  })

  it('is the same while the menu is not measured yet (height 0)', () => {
    expect(menuPlace(button(560), 200, 0, 1000, 600)).toEqual({ top: 594, left: 100 })
  })

  it('is over the button where the menu does not fit under it (a row at the bottom of the window) and does fit over it', () => {
    // button 500-530: under it the menu would run from 534 to 684 (window 600, margin 8: the last row is 592); over it from 346 to 496
    expect(menuPlace(button(500), 200, 150, 1000, 600)).toEqual({ top: 346, left: 100 })
  })

  it('stays under the button where it fits neither under nor over it (the window is lower than the menu)', () => {
    expect(menuPlace(button(100), 200, 700, 1000, 600)).toEqual({ top: 134, left: 100 })
  })

  it('fits under the button exactly up to the margin: 592 is the last row it may reach', () => {
    // under the button 400-430 from 434 to 592 (height 158): fits; one more pixel does not
    expect(menuPlace(button(400), 200, 158, 1000, 600).top).toBe(434)
    expect(menuPlace(button(400), 200, 159, 1000, 600).top).toBe(400 - 4 - 159)
  })

  it('is kept on screen at the right edge and at the left edge', () => {
    // a button at 900: a menu 200 wide may begin at 1000 - 200 - 8 = 792 at the latest
    expect(menuPlace({ left: 900, top: 100, bottom: 130 }, 200, 100, 1000, 600).left).toBe(792)
    expect(menuPlace({ left: -50, top: 100, bottom: 130 }, 200, 100, 1000, 600).left).toBe(8)
  })
})
