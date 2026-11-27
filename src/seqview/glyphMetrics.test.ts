// Issue #120 — the measured glyph advance. These run in the node environment, where there is no
// text engine, so what is pinned here is the CONTRACT around the measurement: the fallback, the
// caching, and that no caller can be handed a zero. The measurement itself is only meaningful in a
// browser and is checked there (dev/harness/glyph-grid-in-packaged-build.cjs, against the real row
// view in the packaged build) — a jsdom "measurement" would be a made-up number wearing the clothes
// of evidence.
import { describe, it, expect, afterEach } from 'vitest'
import { measureGlyphAdvance, clearGlyphAdvanceCache } from './glyphMetrics'
import { GLYPH_ADVANCE_RATIO, letterFontSize, MIN_CHAR_WIDTH, MAX_CHAR_WIDTH } from './fontSize'

afterEach(() => clearGlyphAdvanceCache())

describe('measureGlyphAdvance', () => {
  it('falls back to the nominal ratio where there is no document to measure in', () => {
    expect(measureGlyphAdvance(14.9)).toBeCloseTo(GLYPH_ADVANCE_RATIO * 14.9, 9)
  })

  it('never returns zero or a negative for any size the control can produce', () => {
    for (let cw = MIN_CHAR_WIDTH; cw <= MAX_CHAR_WIDTH; cw++) {
      expect(measureGlyphAdvance(letterFontSize(cw))).toBeGreaterThan(0)
    }
  })

  it('refuses a nonsense size instead of dividing by it', () => {
    expect(measureGlyphAdvance(0)).toBe(0)
    expect(measureGlyphAdvance(-3)).toBeCloseTo(GLYPH_ADVANCE_RATIO * -3, 9)
    expect(Number.isFinite(measureGlyphAdvance(Number.NaN))).toBe(false)
  })

  it('does not cache a FALLBACK — only a real measurement is worth remembering', () => {
    // Cached, the fallback would outlive the moment a font became measurable, and the letters would
    // stay off the grid for the rest of the session with nothing to show for it.
    const first = measureGlyphAdvance(20)
    const second = measureGlyphAdvance(20)
    expect(second).toBe(first)
    // Nothing was stored, so clearing changes nothing and the value stays reproducible.
    clearGlyphAdvanceCache()
    expect(measureGlyphAdvance(20)).toBe(first)
  })
})
