// Every annotation right-click menu (selection, feature, primer, part) must pass through
// `withoutUnsafeNativeItems`, which drops OVE's lossy reverse complement (BL-24), its name-based
// "Remove Duplicates" and its own Create > New Primer (27.09.2026).
//
// Found by the UX review of 09.10.2026: only the SELECTION menu was filtered, so the very items
// removed on purpose were one right-click on a feature away. A source guard, because DocPane's
// module graph reaches ove.css, which the node test environment cannot parse.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync(new URL('./DocPane.tsx', import.meta.url), 'utf8')

describe('annotation right-click menus', () => {
  for (const kind of ['feature', 'primer', 'part']) {
    it(`the ${kind} menu is filtered`, () => {
      const handler = src.slice(src.indexOf(`${kind}RightClicked:`), src.indexOf(`${kind}RightClicked:`) + 400)
      expect(handler).toContain('withoutUnsafeNativeItems(items)')
    })
  }

  it('the selection menu is filtered', () => {
    const handler = src.slice(src.indexOf('selectionLayerRightClicked:'), src.indexOf('selectionLayerRightClicked:') + 600)
    expect(handler).toContain('withoutUnsafeNativeItems(items)')
  })

  it('the filter drops Remove Duplicates and the native revcomp, at any depth', () => {
    const fn = src.slice(src.indexOf('function withoutUnsafeNativeItems'), src.indexOf('function withoutUnsafeNativeItems') + 700)
    expect(fn).toContain('isNativeRevcompSelection')
    expect(fn).toContain('isNativeRemoveDuplicates')
    expect(fn).toContain('submenu: withoutUnsafeNativeItems(sub)')
    expect(fn).toContain('withoutNativeNewPrimer')
  })
})
