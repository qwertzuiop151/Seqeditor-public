// UI prototype F7 (28.11.2026): the start screen lists Enzymes, GC profile and Local structure too, and every tile has the one button
// look. BLAST and Enzymes cutting here stay off: they act on a selected region, so queued from the start screen they would start on
// nothing.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { MODULE_INFO } from './moduleCatalog'

describe('start screen tiles (UI prototype F7)', () => {
  it('lists the modules a construct alone is enough for', () => {
    for (const id of ['enzymes', 'tool:gc-profile', 'tool:local-structure']) expect(MODULE_INFO[id].tile).toBe(true)
  })
  it('leaves out the modules that need a selected region', () => {
    for (const id of ['blast', 'enzymes-here']) expect(MODULE_INFO[id].tile).toBeFalsy()
  })
  it('a tile is drawn with the button variables of File and Save', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')
    const rule = css.slice(css.indexOf('.app-start__module {'), css.indexOf('}', css.indexOf('.app-start__module {')))
    expect(rule).toContain('var(--button-bg)')
    expect(rule).toContain('var(--button-edge)')
  })
})
