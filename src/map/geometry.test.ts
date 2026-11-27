import { describe, it, expect } from 'vitest'
import {
  TAU,
  arcPathForText,
  bpToAngle,
  bpToX,
  clampViewStart,
  describeAnnularSector,
  describeDirectionalAnnularSector,
  fitPxPerBp,
  normalizeAngle,
  pointOnCircle,
  visibleBpSpan,
  xToBp,
  zoomLinear,
  type LinearView,
} from './geometry'

const v: LinearView = { viewStartBp: 100, pxPerBp: 2, widthPx: 400 }

describe('linear geometry', () => {
  it('bpToX and xToBp are inverses', () => {
    const x = bpToX(250, v)
    expect(x).toBe((250 - 100) * 2)
    expect(xToBp(x, v)).toBeCloseTo(250)
  })

  it('visibleBpSpan = width / pxPerBp', () => {
    expect(visibleBpSpan(v)).toBe(200)
  })

  it('fitPxPerBp fits the whole sequence', () => {
    expect(fitPxPerBp(1000, 500)).toBe(0.5)
    expect(fitPxPerBp(0, 500)).toBe(1)
  })

  it('clampViewStart centers when the whole sequence fits', () => {
    // span 200 > seqLen 100 -> centered at (100-200)/2 = -50
    expect(clampViewStart(0, { widthPx: 400, pxPerBp: 2 }, 100)).toBe(-50)
  })

  it('clampViewStart keeps the window inside the sequence', () => {
    // span 200, seqLen 1000 -> max start = 800
    expect(clampViewStart(5000, { widthPx: 400, pxPerBp: 2 }, 1000)).toBe(800)
    expect(clampViewStart(-10, { widthPx: 400, pxPerBp: 2 }, 1000)).toBe(0)
  })

  it('zoomLinear keeps the anchored base fixed on screen', () => {
    const anchorX = 120
    const anchorBpBefore = xToBp(anchorX, v)
    const nv = zoomLinear(v, 2, anchorX, { min: 0.01, max: 100 })
    expect(nv.pxPerBp).toBe(4)
    expect(xToBp(anchorX, nv)).toBeCloseTo(anchorBpBefore)
  })

  it('zoomLinear respects bounds', () => {
    expect(zoomLinear(v, 100, 0, { min: 0.01, max: 5 }).pxPerBp).toBe(5)
    expect(zoomLinear(v, 0.0001, 0, { min: 0.5, max: 100 }).pxPerBp).toBe(0.5)
  })
})

describe('circular geometry', () => {
  it('maps 0 bp to the top of the circle', () => {
    expect(bpToAngle(0, 1000)).toBeCloseTo(-Math.PI / 2)
  })

  it('advances a quarter turn at 1/4 of the sequence', () => {
    expect(bpToAngle(250, 1000)).toBeCloseTo(-Math.PI / 2 + TAU / 4)
  })

  it('applies rotation offset', () => {
    expect(bpToAngle(0, 1000, 0.5)).toBeCloseTo(-Math.PI / 2 + 0.5)
  })

  it('pointOnCircle sits on the radius', () => {
    const p = pointOnCircle(0, 0, 10, 0)
    expect(p.x).toBeCloseTo(10)
    expect(p.y).toBeCloseTo(0)
  })

  it('describeAnnularSector produces a closed arc path', () => {
    const d = describeAnnularSector(50, 50, 20, 30, 0, Math.PI / 2)
    expect(d).toMatch(/^M /)
    expect(d).toContain('A 30 30') // outer arc
    expect(d).toContain('A 20 20') // inner arc
    expect(d.trim().endsWith('Z')).toBe(true)
  })

  it('describeDirectionalAnnularSector tapers to a tip at the strand end (issue #43)', () => {
    const cx = 50
    const cy = 50
    const rInner = 20
    const rOuter = 30
    const a0 = 0
    const a1 = Math.PI / 2
    const rMid = (rInner + rOuter) / 2 // 25
    const fwd = describeDirectionalAnnularSector(cx, cy, rInner, rOuter, a0, a1, true, 8)
    const rev = describeDirectionalAnnularSector(cx, cy, rInner, rOuter, a0, a1, false, 8)
    // Both are closed ring segments with the two band radii present.
    for (const d of [fwd, rev]) {
      expect(d).toMatch(/^M /)
      expect(d).toContain('A 30 30')
      expect(d).toContain('A 20 20')
      expect(d.trim().endsWith('Z')).toBe(true)
    }
    // Forward tip sits at the a1 end (angle PI/2 → point straight below center at rMid).
    const fwdTip = pointOnCircle(cx, cy, rMid, a1)
    expect(fwd).toContain(`L ${fwdTip.x} ${fwdTip.y}`)
    // Reverse tip sits at the a0 end (angle 0 → point to the right of center at rMid) and
    // the path OPENS with a move to that tip.
    const revTip = pointOnCircle(cx, cy, rMid, a0)
    expect(rev.startsWith(`M ${revTip.x} ${revTip.y}`)).toBe(true)
    // The two directions produce different paths.
    expect(fwd).not.toBe(rev)
  })

  it('normalizeAngle wraps into [0, TAU)', () => {
    expect(normalizeAngle(-0.1)).toBeCloseTo(TAU - 0.1)
    expect(normalizeAngle(TAU + 0.2)).toBeCloseTo(0.2)
  })

  it('arcPathForText flips only on the bottom half (so labels stay upright)', () => {
    // Top of the circle (mid ≈ -PI/2): text reads left→right, no flip.
    const top = arcPathForText(0, 0, 50, -Math.PI / 2 - 0.2, -Math.PI / 2 + 0.2)
    expect(top.reversed).toBe(false)
    expect(top.d).toMatch(/^M .* A 50 50 0 0 1 /) // sweep 1 (forward)
    // Bottom of the circle (mid ≈ +PI/2): reversed so glyphs are not upside-down.
    const bottom = arcPathForText(0, 0, 50, Math.PI / 2 - 0.2, Math.PI / 2 + 0.2)
    expect(bottom.reversed).toBe(true)
    expect(bottom.d).toMatch(/ A 50 50 0 0 0 /) // sweep 0 (reversed)
  })
})
