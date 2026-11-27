import { describe, it, expect } from 'vitest'
import { matchFiles, matchFolderFiles, QUICKOPEN_EXTS, type QuickOpenFile } from './quickOpen'

const FILES = [
  'pJF1233.gb',
  'pJF1200.sbd',
  'pDC128.sbd',
  'pDC128.gb',
  'readme.md', // unknown ext → excluded
  'notes.docx', // unknown ext → excluded
  'top_level.txt', // .txt is too generic for the recursive picker → excluded
  'GreenGate.seqdesign',
  'oJF_primers.fasta',
  'pjf99.gbk', // lowercase, still matches "pJF"
]

describe('matchFiles', () => {
  // Issue #173: a whole file name pasted WITH its extension found nothing, because names are
  // compared without theirs.
  it('finds a file by its full name including the extension', () => {
    expect(matchFiles(FILES, 'pjf99.gbk')).toEqual(['pjf99.gbk'])
    expect(matchFiles(FILES, ' pDC128.SBD ')[0]).toBe('pDC128.sbd')
    expect(matchFolderFiles([{ folderIdx: 0, folderName: 'GG', rel: '.sbd files/pGGA001.gbk' }], 'pGGA001.gbk').map((f) => f.rel)).toEqual(['.sbd files/pGGA001.gbk'])
  })

  it('excludes files with unknown extensions', () => {
    const out = matchFiles(FILES, '')
    expect(out).not.toContain('readme.md')
    expect(out).not.toContain('notes.docx')
    expect(out).not.toContain('top_level.txt') // .txt no longer surfaced by Quick-open
    expect(out.every((n) => QUICKOPEN_EXTS.some((e) => n.toLowerCase().endsWith(e)))).toBe(true)
  })

  it('empty query lists all openable files, sorted', () => {
    const out = matchFiles(FILES, '')
    expect(out).toContain('pJF1233.gb')
    expect(out).toContain('GreenGate.seqdesign')
    // sorted case-insensitively
    const sorted = [...out].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    expect(out).toEqual(sorted)
  })

  it('matches on the basename, case-insensitively', () => {
    const out = matchFiles(FILES, 'pjf')
    expect(out).toEqual(expect.arrayContaining(['pJF1233.gb', 'pJF1200.sbd', 'pjf99.gbk']))
    expect(out).not.toContain('pDC128.sbd')
  })

  it('ranks prefix matches above substring matches', () => {
    const files = ['xxpJF.gb', 'pJF1233.gb']
    const out = matchFiles(files, 'pjf')
    expect(out[0]).toBe('pJF1233.gb') // starts with pjf → first
    expect(out[1]).toBe('xxpJF.gb') // substring → after
  })

  it('finds a specific construct by full name', () => {
    expect(matchFiles(FILES, 'pJF1233')).toEqual(['pJF1233.gb'])
  })

  it('respects the result limit', () => {
    const many = Array.from({ length: 50 }, (_, i) => `pX${i}.gb`)
    expect(matchFiles(many, 'pX', 5)).toHaveLength(5)
  })

  it('matches a name that has multiple files with different extensions', () => {
    const out = matchFiles(FILES, 'pdc128')
    expect(out).toEqual(expect.arrayContaining(['pDC128.sbd', 'pDC128.gb']))
  })

  it('matches sub-folder files by the construct (leaf) name and keeps the relative path', () => {
    const nested = ['Project A/pDC300.gb', 'Old/backups/pDC300.sbd', 'pDC128.gb']
    // typing the construct name matches regardless of which sub-folder it lives in…
    const out = matchFiles(nested, 'pdc300')
    expect(out).toEqual(expect.arrayContaining(['Project A/pDC300.gb', 'Old/backups/pDC300.sbd']))
    // …and the folder name in the path is NOT what the query matches against.
    expect(matchFiles(nested, 'project')).toEqual([]) // 'project' is a folder, not a construct name
  })
})

describe('matchFolderFiles (FB-25 multi-folder)', () => {
  const files: QuickOpenFile[] = [
    { folderIdx: 0, folderName: 'Institute plasmids', rel: 'pDC126f.sbd' },
    { folderIdx: 0, folderName: 'Institute plasmids', rel: 'sub/pJF1456.sbd' },
    { folderIdx: 1, folderName: 'My DNA-maps', rel: 'GreenGate.seqdesign' },
    { folderIdx: 1, folderName: 'My DNA-maps', rel: 'notes.docx' }, // unknown ext → excluded
  ]

  it('searches across ALL folders and keeps each file tagged with its folder', () => {
    const out = matchFolderFiles(files, '')
    const rels = out.map((f) => f.rel)
    expect(rels).toContain('pDC126f.sbd') // folder 0
    expect(rels).toContain('GreenGate.seqdesign') // folder 1 — a .seqdesign from the OTHER folder
    expect(rels).not.toContain('notes.docx') // unknown ext excluded
    // the design carries folderIdx 1 so it reads from the right folder
    expect(out.find((f) => f.rel === 'GreenGate.seqdesign')?.folderIdx).toBe(1)
  })

  it('finds a design (issue #19) that lives in a second, personal folder', () => {
    const out = matchFolderFiles(files, 'greengate')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ folderIdx: 1, rel: 'GreenGate.seqdesign' })
  })

  it('matches on the construct leaf name, not the sub-folder', () => {
    const out = matchFolderFiles(files, 'pjf1456')
    expect(out.map((f) => f.rel)).toEqual(['sub/pJF1456.sbd'])
  })
})
