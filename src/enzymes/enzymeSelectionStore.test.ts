// Issue #68 — the enzymes a construct is displayed with must come back when it is opened again,
// WITHOUT a new window inheriting another window's enzymes (FB-32). Both rules at once is the whole
// point of keying the memory by construct rather than by window.

import { describe, it, expect, beforeEach } from 'vitest'
import { installLocalStorageMock } from './localStorageMock'
import {
  constructKey,
  loadConstructSelection,
  saveConstructSelection,
  forgetConstructSelection,
  rememberedConstructCount,
  MAX_REMEMBERED_CONSTRUCTS,
} from './enzymeSelectionStore'
import type { FilterEntry } from './enzymeTypes'

const sel = (...names: string[]): FilterEntry[] => names.map((n) => ({ value: n.toLowerCase(), label: n }))

installLocalStorageMock()

beforeEach(() => {
  localStorage.clear()
})

describe('constructKey', () => {
  it('prefers the file path, which survives a window title change', () => {
    expect(constructKey('F:/lab/pDC128.gb', 'pDC128')).toBe('f:/lab/pdc128.gb')
  })

  it('falls back to the title when there is no path (a web-build handle)', () => {
    expect(constructKey(undefined, 'pDC128.gb')).toBe('pdc128.gb')
  })

  it('refuses a placeholder title, so two blank windows are not one construct', () => {
    // Found by the live harness, not by reasoning: with the title used blindly, both "new
    // sequence" windows key to "untitled sequence", the second inherits the first's enzymes, and
    // the fix for #68 quietly reintroduces the inheritance FB-32 forbids.
    expect(constructKey(undefined, 'Untitled sequence')).toBe('')
    expect(constructKey(undefined, 'Untitled')).toBe('')
    expect(constructKey(undefined, 'Untitled design')).toBe('')
    // Saved to a file, it has a path — and from then on it is remembered.
    expect(constructKey('F:/lab/now-saved.gb', 'Untitled sequence')).toBe('f:/lab/now-saved.gb')
  })

  it('treats one file on Windows as one construct regardless of case', () => {
    expect(constructKey('F:\\Lab\\PDC128.gb', 'x')).toBe(constructKey('f:\\lab\\pdc128.gb', 'x'))
  })

  it('is empty when there is nothing to key on, so nothing gets remembered', () => {
    expect(constructKey(undefined, '')).toBe('')
  })
})

describe('per-construct enzyme memory', () => {
  it('gives back exactly what was stored for that construct', () => {
    const key = constructKey('F:/lab/pDC128.gb', 'pDC128')
    saveConstructSelection(key, sel('EcoRI', 'BamHI'))
    expect(loadConstructSelection(key)).toEqual(sel('EcoRI', 'BamHI'))
  })

  it('keeps constructs apart — this is what stops a new window inheriting (FB-32)', () => {
    saveConstructSelection(constructKey('F:/lab/a.gb', 'a'), sel('EcoRI'))
    expect(loadConstructSelection(constructKey('F:/lab/b.gb', 'b'))).toBeNull()
  })

  it('reports nothing for a construct never seen', () => {
    expect(loadConstructSelection(constructKey('F:/lab/new.gb', 'new'))).toBeNull()
  })

  it('remembers an EMPTY selection as a real choice, not as "never seen"', () => {
    // Clearing every enzyme is a decision; re-opening must not silently restore an older set.
    const key = constructKey('F:/lab/a.gb', 'a')
    saveConstructSelection(key, sel('EcoRI'))
    saveConstructSelection(key, [])
    expect(loadConstructSelection(key)).toEqual([])
  })

  it('ignores an empty key rather than storing everything under ""', () => {
    saveConstructSelection('', sel('EcoRI'))
    expect(rememberedConstructCount()).toBe(0)
    expect(loadConstructSelection('')).toBeNull()
  })

  it('forgets one construct without touching the others', () => {
    saveConstructSelection('a', sel('EcoRI'))
    saveConstructSelection('b', sel('BamHI'))
    forgetConstructSelection('a')
    expect(loadConstructSelection('a')).toBeNull()
    expect(loadConstructSelection('b')).toEqual(sel('BamHI'))
  })

  it('evicts the least recently used once the cap is reached', () => {
    // A library scan can put hundreds of constructs through the app in one session, and
    // localStorage is small and shared — an unbounded map would eventually break other stores.
    for (let i = 0; i < MAX_REMEMBERED_CONSTRUCTS; i++) saveConstructSelection(`c${i}`, sel('EcoRI'), 1000 + i)
    expect(rememberedConstructCount()).toBe(MAX_REMEMBERED_CONSTRUCTS)

    saveConstructSelection('newest', sel('BamHI'), 999999)
    expect(rememberedConstructCount()).toBe(MAX_REMEMBERED_CONSTRUCTS)
    expect(loadConstructSelection('newest')).toEqual(sel('BamHI'))
    expect(loadConstructSelection('c0')).toBeNull() // the oldest went
    expect(loadConstructSelection(`c${MAX_REMEMBERED_CONSTRUCTS - 1}`)).toEqual(sel('EcoRI'))
  })

  it('re-saving a construct refreshes its age, so an in-use one is not evicted', () => {
    saveConstructSelection('old', sel('EcoRI'), 1)
    for (let i = 0; i < MAX_REMEMBERED_CONSTRUCTS - 1; i++) saveConstructSelection(`c${i}`, sel('EcoRI'), 100 + i)
    saveConstructSelection('old', sel('BamHI'), 999998) // touched again — now the newest
    saveConstructSelection('overflow', sel('EcoRI'), 999999)
    expect(loadConstructSelection('old')).toEqual(sel('BamHI'))
    expect(loadConstructSelection('c0')).toBeNull()
  })
})
