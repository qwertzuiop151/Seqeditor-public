// Two different folder files with one file name can both be added to a Digest window; they are then listed under their paths
// (whole-app review digest-09; accepted 23.11.2026).
import { describe, expect, it } from 'vitest'
import { resolvePickedPlasmids, withFolderPick, type PlasmidInput } from './comparator'

const file = (rel: string, seq: string, folder = 'F'): PlasmidInput => ({
  title: rel.split('/').pop()!,
  sequence: seq,
  circular: true,
  folderFile: { id: `${folder}:${rel}`, pathTitle: rel },
})

describe('folder picks with the same file name', () => {
  it('the second, different file is added and both carry their path', () => {
    const first = withFolderPick([], file('pDC011.gb', 'ACGT'.repeat(50)))
    expect(first.map((p) => p.title)).toEqual(['pDC011.gb'])
    const both = withFolderPick(first, file('backup/pDC011.gb', 'GGCC'.repeat(50)))
    expect(both.map((p) => p.title)).toEqual(['pDC011.gb', 'backup/pDC011.gb'])
    // and both reach the gel
    expect(resolvePickedPlasmids([], new Set(), both).map((p) => p.sequence.slice(0, 4))).toEqual(['ACGT', 'GGCC'])
  })

  it('two files in two subfolders: the first one is renamed to its path as well', () => {
    const one = withFolderPick([], file('old/pDC011.gb', 'ACGT'))
    const both = withFolderPick(one, file('new/pDC011.gb', 'GGCC'))
    expect(both.map((p) => p.title)).toEqual(['old/pDC011.gb', 'new/pDC011.gb'])
  })

  it('the SAME file picked again changes nothing (control)', () => {
    const one = withFolderPick([], file('backup/pDC011.gb', 'ACGT'))
    expect(withFolderPick(one, file('backup/pDC011.gb', 'ACGT'))).toEqual(one)
  })

  it('a file with another name is simply added (control)', () => {
    const one = withFolderPick([], file('pDC011.gb', 'ACGT'))
    expect(withFolderPick(one, file('pDC012.gb', 'GGCC')).map((p) => p.title)).toEqual(['pDC011.gb', 'pDC012.gb'])
  })
})
