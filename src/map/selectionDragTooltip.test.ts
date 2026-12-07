// The selection length beside the pointer while dragging (issue #223, 28.11.2026): shown only during a
// drag that changed the selection, in the status bar's wording, origin-spanning selections included.
import { describe, expect, it } from 'vitest'
import { dragTooltipExtent, selKey } from './selectionDragTooltipModel'
import { selectionExtent } from '../util/rangeGeometry'

describe('dragTooltipExtent', () => {
  const sel = { start: 110, end: 318 }

  it('a drag that made a selection shows its length and 1-based bounds', () => {
    expect(dragTooltipExtent(true, '', sel, 4400)).toEqual({ length: 209, bounds: '111-319' })
  })

  it('nothing without a drag: a held button that has not travelled, or a released one', () => {
    expect(dragTooltipExtent(false, '', sel, 4400)).toBeNull()
  })

  it('nothing when the drag left the selection as it was at the press (a pan, a scrollbar, a window)', () => {
    expect(dragTooltipExtent(true, selKey(sel), sel, 4400)).toBeNull()
  })

  it('a drag that changed an earlier selection shows the new one', () => {
    expect(dragTooltipExtent(true, selKey({ start: 0, end: 9 }), sel, 4400)).toEqual({ length: 209, bounds: '111-319' })
  })

  it('issue #234: once the drag has changed the selection the badge stays where the selection equals the one at the press', () => {
    // a range dragged a second time, or a drag that returns to where it began, passes through the selection held at the press
    expect(dragTooltipExtent(true, selKey(sel), sel, 4400, true)).toEqual({ length: 209, bounds: '111-319' })
    // without a change since the press (a pan, a scrollbar, a window) it still shows nothing
    expect(dragTooltipExtent(true, selKey(sel), sel, 4400, false)).toBeNull()
  })

  it('a caret mid-drag still shows nothing after a change', () => {
    expect(dragTooltipExtent(true, selKey(sel), { start: -1, end: -1 }, 4400, true)).toBeNull()
  })

  it('nothing for a caret (no range)', () => {
    expect(dragTooltipExtent(true, '', { start: -1, end: -1 }, 4400)).toBeNull()
    expect(dragTooltipExtent(true, '', undefined, 4400)).toBeNull()
  })

  it('an origin-spanning selection counts across the origin', () => {
    expect(dragTooltipExtent(true, '', { start: 4300, end: 119 }, 4400)).toEqual({ length: 220, bounds: '4301-120' })
  })
})

describe('selectionExtent (the status bar and the drag tooltip share it)', () => {
  it('one base', () => expect(selectionExtent(0, 0, 10)).toEqual({ length: 1, bounds: '1-1' }))
  it('the whole construct', () => expect(selectionExtent(0, 9, 10)).toEqual({ length: 10, bounds: '1-10' }))
  it('none without a range or a sequence', () => {
    expect(selectionExtent(-1, -1, 10)).toBeNull()
    expect(selectionExtent(0, 3, 0)).toBeNull()
  })
})
