// A file at the root of a drive keeps the root as its folder.
//
// Whole-app review packet 3, io-folders-quickopen-diagnostics-04/-05: 'F:\test.gb' was split into 'F:' and 'test.gb'. The main process
// resolves 'F:' against the current directory OF THAT DRIVE, so a double-clicked F:\test.gb was read from <cwd on F:>\test.gb (or
// reported as ENOENT), and an oligo list stored at a drive root was read from the wrong place too.
import { describe, expect, it } from 'vitest'
import { splitPath } from './splitPath'
import { readPathAsFile, splitPath as reExported } from './openExternalPaths'
import { listFolders } from './oligoSources'

describe('splitPath', () => {
  it('a file at a drive root: the folder is the root with its separator', () => {
    expect(splitPath('F:\\test.gb')).toEqual(['F:\\', 'test.gb'])
    expect(splitPath('F:/test.gb')).toEqual(['F:/', 'test.gb'])
  })

  it('a file at the POSIX root: the folder is /', () => {
    expect(splitPath('/test.gb')).toEqual(['/', 'test.gb'])
  })

  it('controls: nested paths and a bare name are split as before', () => {
    expect(splitPath('F:\\lab\\plasmids\\pDC128.gb')).toEqual(['F:\\lab\\plasmids', 'pDC128.gb'])
    expect(splitPath('D:/lists/oJF.xlsx')).toEqual(['D:/lists', 'oJF.xlsx'])
    expect(splitPath('pDC128.gb')).toEqual(['', 'pDC128.gb'])
    expect(reExported).toBe(splitPath)
  })

  it('a double-clicked file at a drive root is asked of the bridge as root + name', async () => {
    const asked: string[] = []
    const g = globalThis as Record<string, unknown>
    g.window = { seqEditorNative: { readFile: async (dir: string, name: string) => (asked.push(`${dir}|${name}`), { name, data: new ArrayBuffer(0), path: `${dir}${name}` }) } }
    try {
      await readPathAsFile('F:\\test.gb')
    } finally {
      delete g.window
    }
    expect(asked).toEqual(['F:\\|test.gb'])
  })

  it('an oligo list stored at a drive root has the root as its folder', () => {
    expect(listFolders([{ name: 'oJF.xlsx', path: 'F:\\oJF.xlsx', parse: { oligos: [], skipped: 0 } }])).toEqual(['F:\\'])
  })
})
