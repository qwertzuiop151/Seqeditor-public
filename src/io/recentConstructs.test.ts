// Issue #95 — with nothing typed, Quick-open leads with the constructs opened last.
import { describe, it, expect } from 'vitest'
import { withRecent, recentRank, recentKey, RECENT_LIMIT, recentItems, rowsToList, TYPED_ROWS, documentKey, documentKindLabel, isDocumentKey, pathOfDocumentKey, noteDocumentFile, recordRecentKey, forgetRecentKey, resetRecentStoreForTests } from './recentConstructs'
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

// Issue #224 (03.12.2026): 50 (was 20), the field with nothing typed lists all of them (was 12 rows); 10.12.2026: 200, constructs and documents together, and the start screen lists none of them (issue #249: "bloat", the field shows them).
describe('the length of the list of recently opened constructs', () => {
  it('remembers the last 200 opens', () => {
    expect(RECENT_LIMIT).toBe(200)
    let r: string[] = []
    for (let i = 0; i < 230; i++) r = withRecent(r, `k${i}`)
    expect(r).toHaveLength(200)
    expect(r[0]).toBe('k229')
    expect(r[199]).toBe('k30')
  })

  it('lists as many rows as there are recent constructs when nothing is typed, and never fewer than the rows of a typed text', () => {
    expect(rowsToList('', 50)).toBe(50)
    expect(rowsToList('  ', 31)).toBe(31)
    expect(rowsToList('', 5)).toBe(TYPED_ROWS)
    expect(rowsToList('', 0)).toBe(TYPED_ROWS)
  })

  it('a typed text keeps its 12 rows however many constructs were opened', () => {
    expect(rowsToList('pDC', 50)).toBe(TYPED_ROWS)
    expect(TYPED_ROWS).toBe(12)
  })

  it('the field with nothing typed shows every recent construct, most recent first, and the rest of the folder only after them', () => {
    const many = Array.from({ length: 80 }, (_, i) => file(`f${String(i).padStart(2, '0')}.gb`))
    const opened = Array.from({ length: 40 }, (_, i) => `f${String(79 - i).padStart(2, '0')}.gb`) // f79 most recent ... f40 oldest
    const rows = matchFolderFiles(many, '', rowsToList('', opened.length), (f) => recentRank(opened, f.rel))
    expect(rows).toHaveLength(40)
    expect(rows.map((f) => f.rel)).toEqual(opened)
    // control: with the old fixed 12 the same field shows 12
    expect(matchFolderFiles(many, '', TYPED_ROWS, (f) => recentRank(opened, f.rel))).toHaveLength(12)
  })
})

// Issues #248 and #249 (10.12.2026): an assembly, a Modular cloning window, an alignment and a design that was opened or saved is in the list beside the constructs.
describe('documents in the list of recently opened', () => {
  const store = (): string[] => JSON.parse(localStorage.getItem('seqeditor.quickopen.recent.v1') ?? '[]')
  const memory = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) } })

  it('tells a document by the extension of its file, and says what the row calls it', () => {
    expect(documentKindLabel('C:\\plans\\OS.seqcloning')).toBe('Assembly')
    expect(documentKindLabel('/home/a/gg.seqgoldengate')).toBe('Modular cloning')
    expect(documentKindLabel('reads.SEQALN')).toBe('Alignment')
    expect(documentKindLabel('D:/x/PlanB.seqdesign')).toBe('Design')
    expect(documentKindLabel('pDC128.gb')).toBeNull()
    expect(documentKindLabel('notes.txt')).toBeNull()
  })

  it('has a key that is its path and can never be the key of a construct (a folder key plus a path)', () => {
    const k = documentKey('C:/plans/OS.seqcloning')
    expect(isDocumentKey(k)).toBe(true)
    expect(pathOfDocumentKey(k)).toBe('C:/plans/OS.seqcloning')
    expect(isDocumentKey(recentKey('C:/plasmids', 'pDC128.gb'))).toBe(false)
    expect(pathOfDocumentKey(recentKey('C:/plasmids', 'pDC128.gb'))).toBeNull()
  })

  it('is noted when a file of one of the four kinds is opened or saved, and not for anything else; the newest is first, a second open moves it up', () => {
    memory.clear()
    resetRecentStoreForTests()
    noteDocumentFile('C:/plans/A.seqcloning')
    noteDocumentFile('C:/plans/B.seqaln')
    noteDocumentFile('C:/plasmids/pDC128.gb') // a construct: the field that opened it remembers it by its folder
    noteDocumentFile(undefined)
    noteDocumentFile('C:/plans/A.seqcloning')
    expect(store()).toEqual([documentKey('C:/plans/A.seqcloning'), documentKey('C:/plans/B.seqaln')])
  })

  it('leaves the list when its file is gone, and a construct next to it stays', () => {
    memory.clear()
    resetRecentStoreForTests()
    recordRecentKey(recentKey('C:/plasmids', 'pDC128.gb'))
    noteDocumentFile('C:/plans/Gone.seqdesign')
    forgetRecentKey(documentKey('C:/plans/Gone.seqdesign'))
    expect(store()).toEqual([recentKey('C:/plasmids', 'pDC128.gb')])
  })
})
