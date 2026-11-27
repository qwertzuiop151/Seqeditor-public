// The key of a file of the picked folders ("2:parts/pGGA000.gb": the number of its folder in the set and its path there) is made in ONE place, `idOfFile` in librarySearch.ts.
// It was spelled out by hand in seven more places (whole-app review, level G, A3), two of them in counterSelection.ts, which cannot import fragmentIndex.ts (that one imports
// it), so a copy there was one more spelling of the format. A source guard: it reads every file of the app and fails where the template is written out again.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileOfId, idOfFile } from './librarySearch'

const SRC = join(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sourceFiles(p)
    return e.isFile() && /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
  })
}

// `${a.folderIdx}:${a.rel}` in a template, or the same by concatenation
const SPELLED_OUT = /\$\{[^}]*folderIdx\}:\$\{[^}]*\brel\}|folderIdx\s*\+\s*':'\s*\+\s*[\w.]*rel\b/

describe('the key of a file of the picked folders', () => {
  it('is written out nowhere but in idOfFile', () => {
    const where = sourceFiles(SRC)
      .filter((f) => SPELLED_OUT.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f).replace(/\\/g, '/'))
    expect(where).toEqual(['search/librarySearch.ts'])
  })

  it('is the folder number and the path, and a path that holds a colon still reads back whole', () => {
    expect(idOfFile(0, 'pA.gb')).toBe('0:pA.gb')
    expect(idOfFile(12, 'kit/sub/pB.gb')).toBe('12:kit/sub/pB.gb')
    expect(fileOfId(idOfFile(3, 'a:b.gb'))).toEqual({ folderIdx: 3, rel: 'a:b.gb' })
  })

  it('is read back only from a string that starts with a folder number', () => {
    for (const notAnId of ['', 'pA.gb', ':pA.gb', 'x:pA.gb', '-1:pA.gb', '1.5:pA.gb']) expect(fileOfId(notAnId), notAnId).toBeNull()
  })
})
