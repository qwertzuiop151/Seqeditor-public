// OVE's Create > New Primer is removed from every right-click menu (2026-09-27); ours is the
// one route. Pure half here; the wiring is pinned on DocPane's source because DocPane cannot be
// mounted in the node test environment.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withoutNativeNewPrimer, CREATE_SUBMENU_WITHOUT_NEW_PRIMER } from './nativeCreateMenu'

describe('withoutNativeNewPrimer', () => {
  it('replaces the string holder (background menu) with a submenu lacking newPrimer', () => {
    const out = withoutNativeNewPrimer<unknown>(['rotateToCaretPosition', 'createMenuHolder'])
    expect(out[0]).toBe('rotateToCaretPosition')
    expect(out[1]).toEqual({ text: 'Create', submenu: [...CREATE_SUBMENU_WITHOUT_NEW_PRIMER] })
    expect(JSON.stringify(out)).not.toMatch(/newPrimer/)
  })
  it('replaces the object holder (selection / search-hit menus)', () => {
    const out = withoutNativeNewPrimer<unknown>([{ text: 'Create', cmd: 'createMenuHolder', showInSearchMenu: true }, '--'])
    expect(out[0]).toEqual({ text: 'Create', submenu: [...CREATE_SUBMENU_WITHOUT_NEW_PRIMER] })
    expect(out[1]).toBe('--')
  })
  it('keeps every other create command', () => {
    expect(CREATE_SUBMENU_WITHOUT_NEW_PRIMER).toContain('newFeature')
    expect(CREATE_SUBMENU_WITHOUT_NEW_PRIMER).not.toContain('newPrimer' as never)
  })
  it('the list still matches the bundle: OVE`s own submenu minus newPrimer', () => {
    const ove = readFileSync(resolve(__dirname, '../../node_modules/@teselagen/ove/index.es.js'), 'utf8')
    const m = ove.match(/createMenuHolder: \{[^]*?submenu:[^]*?return \[([^\]]*)\]/)
    expect(m, 'createMenuHolder not found in the OVE bundle').not.toBeNull()
    const names = [...m![1].matchAll(/"([A-Za-z]+)"/g)].map((x) => x[1])
    expect(names.filter((n) => n !== 'newPrimer')).toEqual([...CREATE_SUBMENU_WITHOUT_NEW_PRIMER])
  })
})

describe('DocPane wiring', () => {
  const src = readFileSync(resolve(__dirname, '../workspace/DocPane.tsx'), 'utf8')
  it('every menu carrying OVE`s Create submenu goes through the filter', () => {
    expect(src).toMatch(/backgroundRightClicked: \(items: unknown\[\]\) => withoutNativeNewPrimer\(items\)/)
    expect(src).toMatch(/searchLayerRightClicked: \(items: unknown\[\]\) => withoutNativeNewPrimer\(items\)/)
    // The selection, feature, primer and part menus go through withoutUnsafeNativeItems, which ends
    // in withoutNativeNewPrimer (UX review 09.10.2026 — the annotation menus were unfiltered).
    expect(src).toMatch(/const safe = withoutUnsafeNativeItems\(items\)/)
    expect(src).toMatch(/return withoutNativeNewPrimer\(kept\)/)
  })
})
