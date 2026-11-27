// Issue #120 — the base letters are drawn a few px left of their cells, and the error grows across
// each 100-base chunk. These assert on the quantity the eye sees (how far a letter is from the
// centre of its own cell), not on the attributes that produce it.
import { describe, it, expect } from 'vitest'
import {
  OVE_CHUNK_CONSTANTS,
  correctedConstants,
  chunkTextLayout,
  glyphCenterOffset,
} from './glyphOffset'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  glyphAdvance,
  letterGap,
  MIN_CHAR_WIDTH,
  MAX_CHAR_WIDTH,
  DEFAULT_CHAR_WIDTH,
} from './fontSize'

// The name of the global is imported, never retyped: the guard below compares the patched bundle
// against it, and a typo there would make the guard pass while the bridge was broken.
const GLYPH_ADVANCE_GLOBAL = '__seqEditorGlyphAdvance'

const CHUNK = 100 // OVE's chunkSize

describe('the reported bug, in numbers', () => {
  it("drifts LEFT across a chunk with OVE's hard-coded 8 px advance", () => {
    const cw = DEFAULT_CHAR_WIDTH
    const a = glyphAdvance(cw)
    const first = glyphCenterOffset(0, CHUNK, cw, a, OVE_CHUNK_CONSTANTS)
    const last = glyphCenterOffset(CHUNK - 1, CHUNK, cw, a, OVE_CHUNK_CONSTANTS)
    // Starts on the mark and walks left (they sit a little too far left), worst at the far
    // end of each chunk, then snapping back at the next one.
    expect(Math.abs(first)).toBeLessThan(0.5)
    expect(last).toBeLessThan(-3)
    // A quarter of a cell: enough for a click a few px off to take the neighbouring base, which is
    // the other half of the report.
    expect(Math.abs(last) / cw).toBeGreaterThan(0.2)
  })

  it('gets worse at the larger font stages, where the advance is furthest from 8', () => {
    const drift = (cw: number) =>
      Math.abs(glyphCenterOffset(CHUNK - 1, CHUNK, cw, glyphAdvance(cw), OVE_CHUNK_CONSTANTS))
    expect(drift(MAX_CHAR_WIDTH)).toBeGreaterThan(drift(DEFAULT_CHAR_WIDTH))
  })
})

describe('with the true glyph advance, every letter is centred', () => {
  it('is exact at every cell width and every position in the chunk', () => {
    for (let cw = MIN_CHAR_WIDTH; cw <= MAX_CHAR_WIDTH; cw++) {
      const a = glyphAdvance(cw)
      const c = correctedConstants(a)
      for (const k of [0, 1, 17, 50, 98, CHUNK - 1]) {
        expect(Math.abs(glyphCenterOffset(k, CHUNK, cw, a, c))).toBeLessThan(1e-9)
      }
    }
  })

  it('holds for a SHORT final chunk too — the last row is rarely 100 bases', () => {
    const cw = DEFAULT_CHAR_WIDTH
    const a = glyphAdvance(cw)
    const c = correctedConstants(a)
    for (const n of [2, 3, 7, 41, 99]) {
      for (const k of [0, Math.floor(n / 2), n - 1]) {
        expect(Math.abs(glyphCenterOffset(k, n, cw, a, c))).toBeLessThan(1e-9)
      }
    }
  })

  it('spreads the letters by exactly one cell width', () => {
    const cw = 21
    const a = glyphAdvance(cw)
    const { textLength } = chunkTextLayout(CHUNK, cw, correctedConstants(a))
    const spacing = (textLength - CHUNK * a) / (CHUNK - 1)
    expect(a + spacing).toBeCloseTo(cw, 9)
    // ...which is the gap the font-size rule is designed around, arrived at from the other side.
    expect(spacing).toBeCloseTo(letterGap(cw), 9)
  })
})

describe('the fallback keeps OVE working unpatched', () => {
  it("reproduces OVE's own attributes when the advance is its assumed 8", () => {
    const cw = DEFAULT_CHAR_WIDTH
    const mine = chunkTextLayout(CHUNK, cw, OVE_CHUNK_CONSTANTS)
    expect(mine.xOffset).toBeCloseTo((cw - 8) / 2, 9)
    expect(mine.textLength).toBeCloseTo(CHUNK * cw - (cw - 8) - 3, 9)
  })
})

// The model above is only worth anything if the bundle that draws the letters actually asks for it.
// Same drift guard as rowSpacerHeight.test.ts, and for the same reason: `git pull` does not re-patch
// node_modules, so a correct checked-in patch can ship as an unpatched build (issue #38).
describe('the OVE bundle asks for the real glyph advance', () => {
  const root = resolve(__dirname, '../..')
  // A patch file states the OLD line too, prefixed '-'. Read only what SURVIVES the patch, or the
  // negative half of the check below reports the very line the patch removes.
  const surviving = (text: string, isPatch: boolean) =>
    isPatch
      ? text
          .split('\n')
          .filter((l) => !l.startsWith('-'))
          .join('\n')
      : text
  const usesBridge = (text: string, isPatch = false) => {
    const js = surviving(text, isPatch)
    return (
      js.includes('seqEditorCharMetrics') &&
      js.includes(GLYPH_ADVANCE_GLOBAL) &&
      // both halves of the placement have to come from it, or the letters are half-corrected
      /const \{ fudge, textFudge \} = seqEditorCharMetrics/.test(js) &&
      !/textLength - fudge - fudge2/.test(js)
    )
  }

  it('the OVE fork source carries it', () => {
    expect(usesBridge(readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8'), true)).toBe(true)
  })

  it('the INSTALLED bundle carries it (catches an unapplied patch)', () => {
    const bundle = resolve(root, 'node_modules/@teselagen/ove/index.es.js')
    if (!existsSync(bundle)) return // dependency-free checkout: the patch assertion above stands
    expect(usesBridge(readFileSync(bundle, 'utf8'))).toBe(true)
  })

  it('the global it reads is the one we publish', () => {
    const src = readFileSync(resolve(root, 'src/seqview/oveTranslation.ts'), 'utf8')
    expect(src).toContain(`export const GLYPH_ADVANCE_GLOBAL = '${GLYPH_ADVANCE_GLOBAL}'`)
    // The published value is MEASURED (glyphMetrics), not computed from the nominal ratio -- a
    // computed one was exactly the residual drift reported against v1.45.0.
    expect(src).toContain('[GLYPH_ADVANCE_GLOBAL] = (cw) =>')
    expect(src).toContain('measureGlyphAdvance(letterFontSize(clampCharWidth(cw)))')
  })
})
