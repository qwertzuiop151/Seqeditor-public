// The Overview can only be made as low as its variant zone still fits (review finding align-view-05).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { MINIMAP_MIN_SVG_H, minimapLayout } from './MiniMap'

describe('Overview minimum height', () => {
  it('at the minimum the variant zone is at least 6 px high and lies between the feature bars and the ruler', () => {
    const l = minimapLayout(MINIMAP_MIN_SVG_H)
    expect(l.MIS_H).toBeGreaterThanOrEqual(6)
    expect(l.MIS_Y).toBeGreaterThan(l.FEAT_H)
    expect(l.MIS_Y + l.MIS_H).toBeLessThanOrEqual(l.RULER_Y)
    expect(minimapLayout(MINIMAP_MIN_SVG_H - 1).MIS_H).toBeLessThan(6)
  })

  it('the old minimum (48, svg 42) gave a negative variant zone (the defect)', () => {
    expect(minimapLayout(42).MIS_H).toBeLessThan(0)
  })

  it('the resize grip stops at that height', () => {
    const src = readFileSync(new URL('./AlignmentPanel.tsx', import.meta.url), 'utf8')
    expect(src).toContain('setMinimapHeight(Math.max(MINIMAP_MIN_SVG_H + 6, Math.min(300,')
    expect(src).not.toMatch(/setMinimapHeight\(Math\.max\(48,/)
  })
})
