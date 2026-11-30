// Unit tests for the generic undo stack (audit B10) — the transitions extracted from the
// Designer's hand-rolled history, incl. the drag-coalesce behaviour.
import { describe, expect, it } from 'vitest'
import { initHistory, pushHistory, undoHistory, redoHistory, discardPresent, canUndo, canRedo } from './history'

describe('history stack', () => {
  it('starts empty (no undo/redo)', () => {
    const h = initHistory('a')
    expect(h).toEqual({ past: [], present: 'a', future: [] })
    expect(canUndo(h)).toBe(false)
    expect(canRedo(h)).toBe(false)
  })

  it('push adds an undo step and clears redo', () => {
    let h = initHistory('a')
    h = pushHistory(h, 'b')
    expect(h).toEqual({ past: ['a'], present: 'b', future: [] })
    expect(canUndo(h)).toBe(true)
  })

  it('undo / redo walk the stack and preserve values', () => {
    let h = pushHistory(pushHistory(initHistory('a'), 'b'), 'c') // a -> b -> c
    h = undoHistory(h)
    expect(h.present).toBe('b')
    expect(canRedo(h)).toBe(true)
    h = undoHistory(h)
    expect(h.present).toBe('a')
    expect(canUndo(h)).toBe(false)
    h = redoHistory(h)
    expect(h.present).toBe('b')
  })

  it('coalesce replaces present without adding a step (drag = one undo)', () => {
    let h = pushHistory(initHistory('a'), 'b') // past ['a']
    h = pushHistory(h, 'b1', true)
    h = pushHistory(h, 'b2', true)
    expect(h.past).toEqual(['a']) // still one step
    expect(h.present).toBe('b2')
    expect(undoHistory(h).present).toBe('a') // one undo jumps past the whole coalesced run
  })

  it('coalesce with empty past still records a first step', () => {
    const h = pushHistory(initHistory('a'), 'b', true)
    expect(h.past).toEqual(['a'])
  })

  it('a new push after undo clears the redo future', () => {
    let h = pushHistory(pushHistory(initHistory('a'), 'b'), 'c')
    h = undoHistory(h) // present b, future [c]
    h = pushHistory(h, 'd')
    expect(h.future).toEqual([])
    expect(h.present).toBe('d')
  })

  it('undo / redo are no-ops at the ends', () => {
    const h = initHistory('a')
    expect(undoHistory(h)).toBe(h)
    expect(redoHistory(h)).toBe(h)
  })
})

describe('discardPresent: a cancelled edit leaves no undo and no redo step', () => {
  it('returns to the state before the edit and keeps nothing to redo', () => {
    let h = initHistory('Untitled design')
    h = pushHistory(h, 'p')
    h = pushHistory(h, 'pD', true) // typing coalesces into one step
    const back = discardPresent(h)
    expect(back).toEqual({ past: [], present: 'Untitled design', future: [] })
    expect(canRedo(back)).toBe(false)
  })

  it('keeps an existing redo stack and is a no-op without a past', () => {
    const h = { past: ['a'], present: 'b', future: ['c'] }
    expect(discardPresent(h)).toEqual({ past: [], present: 'a', future: ['c'] })
    const empty = initHistory('a')
    expect(discardPresent(empty)).toBe(empty)
  })
})
