// The cache key and the in-memory tier (the IndexedDB glue is exercised live, as searchIndexCache's is; without IndexedDB, as in this
// environment, only the in-memory tier remains, which is exactly what is tested).
// The key is ORDER-DEPENDENT on purpose: a QuickOpenFile carries its folder's index, so a cached list is only valid for the folders in the
// same order (#190). The search index's key follows the same rule since the whole-app review of 22.11.2026.
import { describe, it, expect } from 'vitest'
import { loadCachedFiles, quickOpenFolderListKey, saveCachedFiles } from './quickOpenFileCache'

describe('quickOpenFolderListKey (#190)', () => {
  const A = { __nativePath: 'F:/plasmids/shared' }
  const B = { __nativePath: 'F:/plasmids/mine' }
  const web = { name: 'shared', kind: 'directory' }

  it('DIFFERS when the order differs (a QuickOpenFile keys on folder index)', () => {
    expect(quickOpenFolderListKey([A, B])).not.toBe(quickOpenFolderListKey([B, A]))
  })

  it('is the same for the same folders in the same order', () => {
    expect(quickOpenFolderListKey([A, B])).toBe(quickOpenFolderListKey([A, B]))
  })

  it('differs when the folder set differs', () => {
    expect(quickOpenFolderListKey([A])).not.toBe(quickOpenFolderListKey([A, B]))
  })

  it('uses the native path for Electron folders and the name for web handles', () => {
    expect(quickOpenFolderListKey([A])).toContain('F:/plasmids/shared')
    expect(quickOpenFolderListKey([web])).toContain('shared')
  })

  it('carries a schema version, so a shape change invalidates old caches', () => {
    expect(quickOpenFolderListKey([A])).toMatch(/^v\d+ /)
  })
})

describe('what a walk leaves for the next start (#190)', () => {
  const files = [
    { folderIdx: 0, folderName: 'shared', rel: 'pDC044.gb' },
    { folderIdx: 0, folderName: 'shared', rel: 'sub/pDC045f.gbk' },
  ]
  const whole = { truncated: false, reason: null, truncatedFolders: [] as string[] }

  it('gives the list back with the reason it was cut short and the folders it names, so the notice reads right at once', async () => {
    // Without these the notice read "Incomplete list: the scan stopped early in 0 folders." until the walk finished, and a cut-short walk is the
    // normal outcome on the institute share.
    const key = quickOpenFolderListKey([{ __nativePath: 'W:/shared' }])
    await saveCachedFiles(key, files, { truncated: true, reason: 'time', truncatedFolders: ['shared'] }, 1000)
    const got = await loadCachedFiles(key)
    expect(got?.files).toEqual(files)
    expect(got?.scan).toEqual({ truncated: true, reason: 'time', truncatedFolders: ['shared'] })
  })

  it('does not replace a list with an empty one (a share that was offline reads as no files at all)', async () => {
    const key = quickOpenFolderListKey([{ __nativePath: 'W:/offline-share' }])
    await saveCachedFiles(key, files, whole, 1)
    await saveCachedFiles(key, [], whole, 2)
    expect((await loadCachedFiles(key))?.files).toEqual(files)
  })

  it('does not replace a list with the list of a walk in which a folder could not be read: that one lacks the folder\'s files', async () => {
    // whole-app review 22.11.2026: such a walk is now told apart from a complete one (reason `unreadable`)
    const key = quickOpenFolderListKey([{ __nativePath: 'C:/local' }, { __nativePath: 'W:/share-that-goes-offline' }])
    const both = [...files, { folderIdx: 1, folderName: 'share', rel: 'pDC128.gb' }]
    await saveCachedFiles(key, both, whole, 1)
    await saveCachedFiles(key, files, { truncated: true, reason: 'unreadable', truncatedFolders: ['share'] }, 2)
    expect((await loadCachedFiles(key))?.files).toEqual(both)
  })

  // REVISED 22.11.2026. This used to require that the cache remembers a list came from "Scan fully", so that the next
  // walk would be a full one too. There is no quick scan any more: every walk is the whole walk, and the stored scan holds no such mark.
  it('stores no "Scan fully" mark: every walk is the whole walk', async () => {
    const key = quickOpenFolderListKey([{ __nativePath: 'W:/slow-share' }])
    await saveCachedFiles(key, files, whole, 1)
    expect(Object.keys((await loadCachedFiles(key))!.scan).sort()).toEqual(['reason', 'truncated', 'truncatedFolders'])
  })

  it('a walk in which one folder was unreadable and another hit a limit is not stored either', async () => {
    const key = quickOpenFolderListKey([{ __nativePath: 'C:/huge' }, { __nativePath: 'W:/share-that-goes-offline' }])
    const both = [...files, { folderIdx: 1, folderName: 'share', rel: 'pDC128.gb' }]
    await saveCachedFiles(key, both, whole, 1)
    // the limit is the reported reason, the unreadable folder is named beside it: the list still lacks that folder's files
    await saveCachedFiles(key, files, { truncated: true, reason: 'time', truncatedFolders: ['huge', 'share'], unreadableFolders: ['share'] }, 2)
    expect((await loadCachedFiles(key))?.files).toEqual(both)
  })

  it('knows nothing about folders it has never walked', async () => {
    expect(await loadCachedFiles(quickOpenFolderListKey([{ __nativePath: 'W:/never-walked' }]))).toBeNull()
  })
})
