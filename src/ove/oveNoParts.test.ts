// Drift guard for "no Parts" (2026-11-22): the app does not work with Parts, a Teselagen annotation kind next to features and primers
// (nobody uses them; 0 of 181 corpus GenBank files hold one). The editor core is told so through its own switch, so every way to make a
// Part and the Parts track go at once; a Part that a file brings stays in the data and is written back (io/preserveSourceText.parts.test.ts).
// The editor is a class component the node environment cannot mount: the wiring is read from the source.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { VIEW_TOGGLES } from '../editor/viewTracks'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('Parts are not a supported annotation kind: %s', (_name, src) => {
  it('the default says so, and features and primers stay supported', () => {
    const at = src.indexOf('const initialSupportedTypes = {')
    expect(at).toBeGreaterThan(0)
    const def = src.slice(at, src.indexOf('};', at))
    expect(def).toMatch(/\bparts: false,/)
    expect(def).toMatch(/\bfeatures: true,/)
    expect(def).toMatch(/\bprimers: true,/)
  })

  it('what the switch gates is still gated by it: "New Part", "Make a Part from Feature", and the drawn tracks', () => {
    const newPart = src.slice(src.indexOf('  newPart: {'), src.indexOf('  newPart: {') + 400)
    expect(newPart).toMatch(/isHidden: [^\n]*!props\.annotationsToSupport\.parts/)
    expect(src).toMatch(/annotationsToSupport: \{ parts: parts2 \} = \{\} \} = this\.props;/)
    expect(src).toMatch(/\.\.\.parts2 \? \[\s*"--",\s*\{\s*text: "Make a Part from Feature"/)
    expect(src).toMatch(/if \(!annotationsToSupport2\[type2\]\) typesToOmit\[type2\] = false;/)
  })
})

describe('the display options', () => {
  it('offer no switch for a track that is never drawn', () => {
    expect(VIEW_TOGGLES.some((t) => t.key === 'parts' || t.label === 'Parts')).toBe(false)
  })
})
