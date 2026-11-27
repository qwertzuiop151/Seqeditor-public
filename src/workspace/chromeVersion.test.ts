// The build number is stated where it is always visible (issue #122, 2026-08-28).
//
// It used to live in `SelectionStatusBar`, which `DocPane` renders — so it existed once per
// sequence window and not at all on the empty canvas, i.e. it was missing in exactly the state
// where "which build is this?" is asked most: the app has just started and shows nothing.
//
// Two assertions, and the second matters as much as the first: the top bar states it, and the
// status bar does NOT, so the answer cannot come to be given in two places that then drift (a
// version printed twice is a version that can disagree with itself).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

describe('the app chrome states which build is running', () => {
  const topBar = read('src/workspace/TopBar.tsx')

  it('the top bar renders the version', () => {
    expect(topBar).toContain('appVersion()')
  })

  it('it sits in the RIGHT ANCHOR group, which overflow never drops', () => {
    const right = topBar.split('app-chrome__group app-chrome__right')[1] ?? ''
    expect(right.split('</div>')[0]).toContain('appVersion()')
  })

  it('the sequence status bar no longer carries a second copy', () => {
    expect(read('src/seqview/SelectionStatusBar.tsx')).not.toContain('appVersion')
  })

  it('the version span is styled (it is dim on purpose, not unstyled)', () => {
    expect(read('src/index.css')).toMatch(/^\.app-chrome__version\s*\{/m)
  })
})
