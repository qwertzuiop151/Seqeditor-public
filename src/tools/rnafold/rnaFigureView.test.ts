// The part of a figure that is shown: whole, or a magnified part that follows the pointer and never leaves the figure.
import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, fullView, isZoomed, keepInside, panView, zoomView } from './rnaFigureView'

const frame = { width: 452, height: 650 }

describe('zooming', () => {
  it('keeps the point under the pointer where it is', () => {
    const v = zoomView(fullView(frame), frame, 0.25, 0.4, 2)
    // the point at 25 % across and 40 % down of the whole figure stays at 25 % and 40 % of the visible part
    expect(v.x + 0.25 * v.w).toBeCloseTo(0.25 * 452, 6)
    expect(v.y + 0.4 * v.h).toBeCloseTo(0.4 * 650, 6)
    expect(v.w).toBeCloseTo(226, 6)
    expect(v.h / v.w).toBeCloseTo(650 / 452, 9)
  })
  it('never shows more than the figure and never magnifies beyond the limit', () => {
    const out = zoomView(fullView(frame), frame, 0.5, 0.5, 0.1)
    expect(out).toEqual(fullView(frame))
    let v = fullView(frame)
    for (let k = 0; k < 60; k++) v = zoomView(v, frame, 0.5, 0.5, 1.25)
    expect(v.w).toBeCloseTo(452 / MAX_ZOOM, 6)
  })
  it('stays inside the figure at the edges', () => {
    const v = zoomView(fullView(frame), frame, 1, 1, 4)
    expect(v.x + v.w).toBeLessThanOrEqual(452 + 1e-9)
    expect(v.y + v.h).toBeLessThanOrEqual(650 + 1e-9)
    const w = zoomView(fullView(frame), frame, 0, 0, 4)
    expect(w.x).toBe(0)
    expect(w.y).toBe(0)
  })
  it('ignores a factor that is not a positive number', () => {
    const v = zoomView(fullView(frame), frame, 0.5, 0.5, 2)
    expect(zoomView(v, frame, 0.5, 0.5, NaN)).toBe(v)
    expect(zoomView(v, frame, 0.5, 0.5, 0)).toBe(v)
  })
})

describe('moving', () => {
  it('follows the pointer: the figure moves the way the pointer travels, so the view moves the other way', () => {
    const start = { x: 100, y: 200, w: 100, h: 143.8 }
    expect(panView(start, frame, 30, -20)).toMatchObject({ x: 70, y: 220 })
  })
  it('stops at the edges of the figure', () => {
    const start = { x: 10, y: 10, w: 100, h: 143.8 }
    expect(panView(start, frame, 500, 500)).toMatchObject({ x: 0, y: 0 })
    expect(panView(start, frame, -900, -900)).toMatchObject({ x: 352, y: 506.2 })
  })
  it('keepInside puts a view that leans out back in without changing its size', () => {
    expect(keepInside({ x: -5, y: 700, w: 100, h: 100 }, frame)).toEqual({ x: 0, y: 550, w: 100, h: 100 })
  })
})

describe('isZoomed', () => {
  it('is false for the whole figure and true for a part', () => {
    expect(isZoomed(fullView(frame), frame)).toBe(false)
    expect(isZoomed(zoomView(fullView(frame), frame, 0.5, 0.5, 2), frame)).toBe(true)
  })
})
