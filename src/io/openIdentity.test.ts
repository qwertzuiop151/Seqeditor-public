// issue #99 — the same construct must never end up in two windows. What that means is decided by
// openIdentityOf, so this pins the two ways it could go wrong: the same file reached differently
// must produce ONE key, and two different files must never share one.
import { describe, expect, it } from 'vitest'
import { identityOfPath, openIdentityOf, normalizePath } from './openIdentity'

/** A File as Quick-open hands it over: tagged with the absolute path it was read from. */
function tagged(name: string, path: string, body = 'ACGT'): File {
  const f = new File([body], name)
  ;(f as { __srcPath?: string }).__srcPath = path
  return f
}

describe('openIdentityOf', () => {
  it('is the same for one file reached through different spellings of its path', () => {
    // Quick-open reports the path the folder walk built; a drag-drop reports the OS spelling. On
    // Windows they differ in separator and case and are the same file.
    const a = tagged('pDC131.gb', 'C:\\Users\\lab\\Plasmids\\pDC131.gb')
    const b = tagged('PDC131.GB', 'c:/users/lab/plasmids/PDC131.gb')
    expect(openIdentityOf(a)).toBe(openIdentityOf(b))
  })

  it('separates two files that share a name in different folders', () => {
    const a = tagged('pDC131.gb', 'C:/Plasmids/2025/pDC131.gb')
    const b = tagged('pDC131.gb', 'C:/Plasmids/2026/pDC131.gb')
    expect(openIdentityOf(a)).not.toBe(openIdentityOf(b))
  })

  it('prefers the path over the caller key, so one file opened two ways is one window', () => {
    // The library search passes `folderIdx:rel`; Quick-open passes nothing. Both must land on the
    // same key when the file carries a path, or a search hit would open a second copy.
    const f = tagged('pDC131.gb', 'C:/Plasmids/pDC131.gb')
    expect(openIdentityOf(f, '0:pDC131.gb')).toBe(identityOfPath('C:/Plasmids/pDC131.gb'))
  })

  it('falls back to the caller key when there is no path (web build)', () => {
    const f = new File(['ACGT'], 'pDC131.gb')
    expect(openIdentityOf(f, '0:sub/pDC131.gb')).toBe('src:0:sub/pDC131.gb')
    // …and two folders holding a file of the same relative name stay apart.
    expect(openIdentityOf(f, '1:sub/pDC131.gb')).not.toBe(openIdentityOf(f, '0:sub/pDC131.gb'))
  })

  it('falls back to name+size+mtime when there is neither', () => {
    const f = new File(['ACGT'], 'pDC131.gb')
    const key = openIdentityOf(f)
    expect(key.startsWith('file:pdc131.gb|4|')).toBe(true)
    // A DIFFERENT construct of the same length must not be mistaken for it… it can't be told apart
    // by this fallback alone, which is exactly why the path is preferred wherever one exists.
    expect(openIdentityOf(new File(['ACGTA'], 'pDC131.gb'))).not.toBe(key)
  })

  it('normalizePath leaves nothing but separator and case to differ', () => {
    expect(normalizePath('C:\\A\\B\\')).toBe('c:/a/b')
  })
})
