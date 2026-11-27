// revealRange stops polling when its window goes away or never loads (review finding workspace-windows-and-documents-14).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const slices: Record<string, { sequenceData?: { sequence?: string }; selectionLayer?: { start: number; end: number } } | undefined> = {}
vi.mock('../ove/selectors', () => ({ getSlice: (name: string) => slices[name] }))
vi.mock('../map/selection', () => ({
  setMapSelection: (start: number, end: number, name: string) => {
    const s = slices[name]
    if (s) s.selectionLayer = { start, end }
  },
}))

// scrollSequenceViewToSelection looks for the row view; in node there is none, so it waits out its own 3 s deadline.
;(globalThis as { document?: unknown }).document ??= { querySelector: () => null }
const { revealRange } = await import('./revealRange')

beforeEach(() => {
  vi.useFakeTimers()
  for (const k of Object.keys(slices)) delete slices[k]
})
afterEach(() => vi.useRealTimers())

describe('revealRange is bounded', () => {
  it('stops once the selection has stuck (control)', () => {
    slices.a = { sequenceData: { sequence: 'ACGT'.repeat(100) }, selectionLayer: { start: -1, end: -1 } }
    revealRange('a', { start: 10, end: 19 })
    vi.advanceTimersByTime(4000)
    expect(slices.a?.selectionLayer).toEqual({ start: 10, end: 19 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops when the window is closed during the reveal (its slice emptied)', () => {
    slices.b = { sequenceData: { sequence: 'ACGT'.repeat(100) }, selectionLayer: { start: -1, end: -1 } }
    revealRange('b', { start: 10, end: 19 })
    vi.advanceTimersByTime(0) // first tick writes the selection
    slices.b = { sequenceData: { sequence: '' } } // OVE's clear on close
    vi.advanceTimersByTime(150 * 20)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('gives up on a slice that never loads, but keeps waiting while a large file may still be read', () => {
    revealRange('c', { start: 0, end: 9 })
    vi.advanceTimersByTime(30_000)
    expect(vi.getTimerCount()).toBe(1) // still waiting
    slices.c = { sequenceData: { sequence: 'ACGT'.repeat(10) }, selectionLayer: { start: -1, end: -1 } }
    vi.advanceTimersByTime(4000)
    expect(slices.c?.selectionLayer).toEqual({ start: 0, end: 9 }) // a late load is still revealed
    revealRange('d', { start: 0, end: 9 })
    vi.advanceTimersByTime(61_000)
    expect(vi.getTimerCount()).toBe(0)
  })
})
