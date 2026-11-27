// BL-20 — base font-size clamp + localStorage persistence helpers.
// The vitest env is 'node' (no DOM), so stub an in-memory localStorage that
// mirrors the browser API our helpers read/write.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHAR_WIDTH_KEY,
  DEFAULT_CHAR_WIDTH,
  MAX_CHAR_WIDTH,
  MIN_CHAR_WIDTH,
  clampCharWidth,
  effectiveCharWidth,
  readStoredCharWidth,
  GLYPH_ADVANCE_RATIO,
  OVE_SEQUENCE_ROW_HEIGHT,
  letterFontSize,
  letterGap,
  sequenceRowHeight,
} from './fontSize'

const STAGES = Array.from(
  { length: MAX_CHAR_WIDTH - MIN_CHAR_WIDTH + 1 },
  (_, i) => MIN_CHAR_WIDTH + i,
)

describe('clampCharWidth', () => {
  it('clamps to the [MIN, MAX] range and rounds', () => {
    expect(clampCharWidth(0)).toBe(MIN_CHAR_WIDTH)
    expect(clampCharWidth(999)).toBe(MAX_CHAR_WIDTH)
    expect(clampCharWidth(12.4)).toBe(12)
    expect(clampCharWidth(12.6)).toBe(13)
  })

  it('falls back to the default on non-finite input (NaN / Infinity)', () => {
    expect(clampCharWidth(NaN)).toBe(DEFAULT_CHAR_WIDTH)
    expect(clampCharWidth(Infinity)).toBe(DEFAULT_CHAR_WIDTH)
  })
})

describe('localStorage persistence (shared key with OVE)', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reuses OVE\'s exact "charWidth" key', () => {
    expect(CHAR_WIDTH_KEY).toBe('charWidth')
  })

  it('reads back a stored, clamped value', () => {
    localStorage.setItem(CHAR_WIDTH_KEY, '15')
    expect(readStoredCharWidth()).toBe(15)
    localStorage.setItem(CHAR_WIDTH_KEY, '9999')
    expect(readStoredCharWidth()).toBe(MAX_CHAR_WIDTH)
  })

  it('returns null when nothing (valid) is stored', () => {
    expect(readStoredCharWidth()).toBeNull()
    localStorage.setItem(CHAR_WIDTH_KEY, '')
    expect(readStoredCharWidth()).toBeNull()
    localStorage.setItem(CHAR_WIDTH_KEY, 'not-a-number')
    expect(readStoredCharWidth()).toBeNull()
  })

  it('effectiveCharWidth prefers the stored value, else the bumped default', () => {
    expect(effectiveCharWidth()).toBe(DEFAULT_CHAR_WIDTH)
    expect(DEFAULT_CHAR_WIDTH).toBeGreaterThan(9) // bumped above OVE's stock 9
    localStorage.setItem(CHAR_WIDTH_KEY, '20')
    expect(effectiveCharWidth()).toBe(20)
  })
})

// The reported defect (2026-08-26): the space between the letters does not change at all
// when the letter size changes. The old rule `max(11, charWidth * 1.15)` filled the
// cell 63.2 % at every width from 10 up, so every stage above the default was the same picture at a
// different scale. These assert the shape that was asked for instead, on the QUANTITIES the eye
// sees — the drawn letter and the gap beside it — not on the font size that produces them.
describe('letter size vs. the gap beside it', () => {
  it('grows the letters at every single step', () => {
    for (let i = 1; i < STAGES.length; i++) {
      const prev = GLYPH_ADVANCE_RATIO * letterFontSize(STAGES[i - 1])
      const here = GLYPH_ADVANCE_RATIO * letterFontSize(STAGES[i])
      expect(here).toBeGreaterThan(prev)
    }
  })

  it('opens the gap at every single step, and faster than the letters grow', () => {
    for (let i = 1; i < STAGES.length; i++) {
      expect(letterGap(STAGES[i])).toBeGreaterThan(letterGap(STAGES[i - 1]))
    }
    // "faster" = the letter's share of its cell keeps falling, which is the thing the old rule held
    // constant. Compared across the whole range so a per-step rounding tie cannot mask a flat ramp.
    const share = (cw: number) => (GLYPH_ADVANCE_RATIO * letterFontSize(cw)) / cw
    expect(share(MAX_CHAR_WIDTH)).toBeLessThan(share(DEFAULT_CHAR_WIDTH))
    expect(share(DEFAULT_CHAR_WIDTH)).toBeLessThan(share(MIN_CHAR_WIDTH))
  })

  it('leaves the two stages the author already approved exactly where they were', () => {
    // The old rule at its bottom stage and at the default: max(11, cw * 1.15).
    expect(letterFontSize(MIN_CHAR_WIDTH)).toBeCloseTo(11, 1)
    expect(letterFontSize(DEFAULT_CHAR_WIDTH)).toBeCloseTo(DEFAULT_CHAR_WIDTH * 1.15, 0)
    // and the bottom stage stays TIGHT — under a pixel of air, as it is today
    expect(letterGap(MIN_CHAR_WIDTH)).toBeLessThan(1)
  })

  it('never lets two letters touch', () => {
    for (const cw of STAGES) expect(letterGap(cw)).toBeGreaterThan(0)
  })
})

describe('the base row band follows the glyph', () => {
  it("never shrinks below OVE's own 15 px", () => {
    for (const cw of STAGES) expect(sequenceRowHeight(cw)).toBeGreaterThanOrEqual(OVE_SEQUENCE_ROW_HEIGHT)
  })

  it('keeps the tallest letter inside its band at every stage', () => {
    // OVE puts the baseline at height * 3/4; a capital of this face reaches ~0.72 em above it.
    for (const cw of STAGES) {
      const h = sequenceRowHeight(cw)
      expect(letterFontSize(cw) * 0.72).toBeLessThanOrEqual((h * 3) / 4 + 0.001)
    }
  })

  it('is what the OVE patch falls back to when nothing has been published yet', () => {
    expect(OVE_SEQUENCE_ROW_HEIGHT).toBe(15)
  })
})
