// A view with its own letter size: the app-wide size neither moves it nor is overwritten by it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAR_WIDTH_KEY } from './fontSize'
import { pinCharWidth, pinnedCharWidthOf, unpinnedOf, withStoredWidthKept } from './pinnedCharWidth'

describe('a view that keeps its own letter size', () => {
  // the vitest environment is 'node' (no DOM): an in-memory localStorage with the browser's API
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is left out of what the app-wide size is written to, until it is released', () => {
    const release = pinCharWidth('cc-junction-0', 15)
    expect(pinnedCharWidthOf('cc-junction-0')).toBe(15)
    expect(unpinnedOf(['main', 'doc-1', 'cc-junction-0', 'cc-junction-1'])).toEqual(['main', 'doc-1', 'cc-junction-1'])
    release()
    expect(pinnedCharWidthOf('cc-junction-0')).toBeUndefined()
    expect(unpinnedOf(['main', 'cc-junction-0'])).toEqual(['main', 'cc-junction-0'])
  })

  it('a release of an older pin does not unpin a newer one for the same editor', () => {
    const first = pinCharWidth('cc-junction-2', 15)
    const second = pinCharWidth('cc-junction-2', 17)
    first()
    expect(pinnedCharWidthOf('cc-junction-2')).toBe(17)
    second()
    expect(pinnedCharWidthOf('cc-junction-2')).toBeUndefined()
  })

  it('the stored app-wide width survives setting a view\'s own size', () => {
    localStorage.setItem(CHAR_WIDTH_KEY, '7')
    withStoredWidthKept(() => localStorage.setItem(CHAR_WIDTH_KEY, '15')) // what OVE does on updateSequenceSpacing
    expect(localStorage.getItem(CHAR_WIDTH_KEY)).toBe('7')
  })

  it('and where nothing was stored, nothing is left behind', () => {
    withStoredWidthKept(() => localStorage.setItem(CHAR_WIDTH_KEY, '15'))
    expect(localStorage.getItem(CHAR_WIDTH_KEY)).toBeNull()
  })

  it('also puts it back when the write fails halfway', () => {
    localStorage.setItem(CHAR_WIDTH_KEY, '9')
    expect(() =>
      withStoredWidthKept(() => {
        localStorage.setItem(CHAR_WIDTH_KEY, '15')
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(localStorage.getItem(CHAR_WIDTH_KEY)).toBe('9')
  })
})
