// Tour prototype (08.12.2026): the list of tours that were shown. A fake storage stands in for the profile's.
import { describe, expect, it } from 'vitest'
import { hasSeen, markSeen, resetSeen } from './tourStore'

function fakeStorage(initial: Record<string, string> = {}, failingWrites = false) {
  const data: Record<string, string> = { ...initial }
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      if (failingWrites) throw new Error('quota')
      data[k] = v
    },
    removeItem: (k: string) => {
      delete data[k]
    },
  }
}

describe('the tours that were shown', () => {
  it('remember a tour once it is marked, and each one on its own', () => {
    const s = fakeStorage()
    expect(hasSeen('welcome', s)).toBe(false)
    markSeen('welcome', s)
    expect(hasSeen('welcome', s)).toBe(true)
    expect(hasSeen('digest', s)).toBe(false)
    markSeen('digest', s)
    expect(JSON.parse(s.data['seqeditor.tour.seen.v1']).sort()).toEqual(['digest', 'welcome'])
  })

  it('are forgotten together when the list is cleared', () => {
    const s = fakeStorage()
    markSeen('welcome', s)
    markSeen('digest', s)
    resetSeen(s)
    expect(hasSeen('welcome', s)).toBe(false)
    expect(hasSeen('digest', s)).toBe(false)
  })

  it('read a damaged list as an empty one, and a storage that refuses to write does not stop the app', () => {
    expect(hasSeen('welcome', fakeStorage({ 'seqeditor.tour.seen.v1': '{not json' }))).toBe(false)
    expect(hasSeen('welcome', fakeStorage({ 'seqeditor.tour.seen.v1': '"welcome"' }))).toBe(false)
    expect(() => markSeen('welcome', fakeStorage({}, true))).not.toThrow()
  })

  it('are kept in the running program where there is no storage at all', () => {
    resetSeen(null)
    expect(hasSeen('digest', null)).toBe(false)
    markSeen('digest', null)
    expect(hasSeen('digest', null)).toBe(true)
    resetSeen(null)
    expect(hasSeen('digest', null)).toBe(false)
  })
})
