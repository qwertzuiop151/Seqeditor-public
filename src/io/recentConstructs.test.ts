// Issue #95 — with nothing typed, Quick-open leads with the constructs opened last.
import { describe, it, expect } from 'vitest'
import { withRecent, recentRank, recentKey, RECENT_LIMIT, recentItems } from './recentConstructs'
import { matchFolderFiles, type QuickOpenFile } from './quickOpen'

describe('recent list', () => {
  it('puts the newest first and never stores a construct twice', () => {
    let r = withRecent([], 'a')
    r = withRecent(r, 'b')
    r = withRecent(r, 'a') // re-opening moves it up rather than adding a second entry
    expect(r).toEqual(['a', 'b'])
  })

  it('caps the list, dropping the oldest', () => {
    let r: string[] = []
    for (let i = 0; i < RECENT_LIMIT + 5; i++) r = withRecent(r, `k${i}`)
    expect(r).toHaveLength(RECENT_LIMIT)
    expect(r[0]).toBe(`k${RECENT_LIMIT + 4}`)
    expect(r).not.toContain('k0')
  })

  it('ranks an unopened construct last rather than first', () => {
    // Infinity, not -1: a plain ascending sort must not float never-opened files to the top.
    expect(recentRank(['a'], 'a')).toBe(0)
    expect(recentRank(['a'], 'zz')).toBe(Infinity)
    expect(recentRank(['a'], 'zz')).toBeGreaterThan(recentRank(['a'], 'a'))
  })

  it('keys on the folder as well as the path, so same-named files in two folders differ', () => {
    expect(recentKey('/share/plasmids', 'pDC128.gb')).not.toBe(recentKey('/home/maps', 'pDC128.gb'))
  })
})

const file = (rel: string, folderIdx = 0): QuickOpenFile => ({ folderIdx, folderName: 'F', rel })

describe('quick-open ordering with recents', () => {
  const files = [file('aaa.gb'), file('bbb.gb'), file('zzz.gb')]
  const rankBy = (recent: string[]) => (f: QuickOpenFile) => recentRank(recent, f.rel)

  it('leads with the recently opened instead of the alphabetically first', () => {
    const out = matchFolderFiles(files, '', 12, rankBy(['zzz.gb']))
    expect(out.map((f) => f.rel)).toEqual(['zzz.gb', 'aaa.gb', 'bbb.gb'])
  })

  it('orders several recents by recency, not by name', () => {
    const out = matchFolderFiles(files, '', 12, rankBy(['zzz.gb', 'bbb.gb']))
    expect(out.map((f) => f.rel)).toEqual(['zzz.gb', 'bbb.gb', 'aaa.gb'])
  })

  it('falls back to alphabetical when nothing has been opened yet', () => {
    const out = matchFolderFiles(files, '', 12, rankBy([]))
    expect(out.map((f) => f.rel)).toEqual(['aaa.gb', 'bbb.gb', 'zzz.gb'])
  })

  it('does NOT let recency outrank a typed prefix match', () => {
    // The point of typing is to name the construct. If recency won here, typing "aa" while zzz was
    // opened last would put zzz above the file actually being searched for.
    const out = matchFolderFiles([file('aaa.gb'), file('zaa.gb')], 'aa', 12, rankBy(['zaa.gb']))
    expect(out[0].rel).toBe('aaa.gb')
  })

  it('still respects the limit, so recents cannot push the list past its cap', () => {
    const many = Array.from({ length: 30 }, (_, i) => file(`f${String(i).padStart(2, '0')}.gb`))
    const out = matchFolderFiles(many, '', 12, rankBy(['f29.gb']))
    expect(out).toHaveLength(12)
    expect(out[0].rel).toBe('f29.gb')
  })
})

// UI prototype F3 (28.11.2026): the start screen lists the recently opened constructs without a click.
describe('recentItems', () => {
  const files = [{ k: 'a' }, { k: 'b' }, { k: 'c' }, { k: 'd' }]
  it('gives the opened ones, most recent first, capped', () => {
    expect(recentItems(files, ['c', 'a', 'd'], (f) => f.k, 2).map((f) => f.k)).toEqual(['c', 'a'])
  })
  it('skips a remembered construct that is not in the folders any more', () => {
    expect(recentItems(files, ['gone', 'b'], (f) => f.k, 8).map((f) => f.k)).toEqual(['b'])
  })
  it('nothing opened yet: nothing', () => {
    expect(recentItems(files, [], (f) => f.k, 8)).toEqual([])
  })
})
