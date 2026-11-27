// Issue #202: the zoom of the alignment panel. What a user judges by eye: in and out are inverse (the way back is the way
// there), the limits hold, 100 % is never jumped over, and the column under the anchor stays under it.
import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEPS, nextZoomStep, scrollLeftAfterZoom, wheelZoom } from './zoomSteps'

describe('zoom buttons', () => {
  it('walk the same stops in both directions, from either end', () => {
    const up: number[] = []
    for (let z = MIN_ZOOM; ; ) { up.push(z); const n = nextZoomStep(z, 1); if (n === z) break; z = n }
    const down: number[] = []
    for (let z = MAX_ZOOM; ; ) { down.push(z); const n = nextZoomStep(z, -1); if (n === z) break; z = n }
    expect(up).toEqual(ZOOM_STEPS)
    expect(down.reverse()).toEqual(ZOOM_STEPS)
  })

  it('from a zoom between two stops (set by the wheel) go to the neighbouring stops', () => {
    expect(nextZoomStep(1.07, 1)).toBe(1.25)
    expect(nextZoomStep(1.07, -1)).toBe(1)
    expect(nextZoomStep(0.9, 1)).toBe(1)
    expect(nextZoomStep(0.9, -1)).toBe(0.8)
  })

  it('stay at the limits', () => {
    expect(nextZoomStep(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
    expect(nextZoomStep(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
  })

  it('contain 100 %, the stop from which letters are drawn', () => {
    expect(ZOOM_STEPS).toContain(1)
    expect(ZOOM_STEPS[0]).toBe(MIN_ZOOM)
    expect(ZOOM_STEPS[ZOOM_STEPS.length - 1]).toBe(MAX_ZOOM)
  })
})

describe('Ctrl+wheel', () => {
  it('one notch in and one notch out are inverse', () => {
    const z = wheelZoom(wheelZoom(2, -100), 100)
    expect(z).toBeCloseTo(2, 10)
  })

  it('never jumps over 100 %', () => {
    expect(wheelZoom(1.1, 100)).toBe(1)
    expect(wheelZoom(0.9, -100)).toBe(1)
    expect(wheelZoom(1, 100)).toBeCloseTo(0.8, 10)
    expect(wheelZoom(1, -100)).toBeCloseTo(1.25, 10)
  })

  it('holds the limits', () => {
    expect(wheelZoom(7.9, -100)).toBe(MAX_ZOOM)
    expect(wheelZoom(0.26, 100)).toBe(MIN_ZOOM)
    expect(wheelZoom(MAX_ZOOM, -100)).toBe(MAX_ZOOM)
  })
})

describe('the column under the anchor', () => {
  // column c begins at padLeft + c * chPx in the scroller's content; on screen it is at that minus scrollLeft
  const colUnder = (scrollLeft: number, x: number, pad: number, chPx: number) => (scrollLeft + x - pad) / chPx

  it('is the same column after the zoom, for every stop and several anchors', () => {
    const pad = 8, base = 7.8
    for (const anchor of [0, 400, 1001, 1996]) {
      for (let i = 0; i + 1 < ZOOM_STEPS.length; i++) {
        for (const [from, to] of [[ZOOM_STEPS[i], ZOOM_STEPS[i + 1]], [ZOOM_STEPS[i + 1], ZOOM_STEPS[i]]]) {
          const before = 31234.5
          const col = colUnder(before, anchor, pad, base * from)
          const after = scrollLeftAfterZoom(before, anchor, pad, to / from)
          expect(colUnder(after, anchor, pad, base * to)).toBeCloseTo(col, 6)
        }
      }
    }
  })

  it('without taking the padding out, the anchor moves by padding x (scale - 1): the error the panel had', () => {
    const pad = 8, scale = 1.25
    const wrong = (1000 + 500) * scale - 500
    expect(wrong - scrollLeftAfterZoom(1000, 500, pad, scale)).toBeCloseTo(pad * (scale - 1), 10)
  })
})
