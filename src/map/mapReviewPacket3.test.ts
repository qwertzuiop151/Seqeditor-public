// Map fixes from the calibration wave of the whole-app review (map-04, map-10, map-11, map-13, map-14, map-19).
// The maps cannot be mounted in vitest's node environment: geometry runs for real, the component wiring is read from the source.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { TAU, circleDragSelection, xToBp, bpToX } from './geometry'

const linearSrc = readFileSync(new URL('./LinearMap.tsx', import.meta.url), 'utf8')

describe('Circular Map drag on a LINEAR construct (map-04)', () => {
  it('a drag from 90 % across 12 o\'clock to 10 % stops at the end instead of wrapping', () => {
    const n = 3000
    const r = circleDragSelection(2700, 0.2 * TAU, n, false)
    expect(r.start).toBeLessThanOrEqual(r.end)
    expect(r).toEqual({ start: 2700, end: 2999 })
    expect(circleDragSelection(300, -0.2 * TAU, n, false)).toEqual({ start: 0, end: 300 })
  })

  it('on a circular construct the same drag wraps across the origin (control), and the default stays circular', () => {
    expect(circleDragSelection(2700, 0.2 * TAU, 3000, true)).toEqual({ start: 2700, end: 300 })
    expect(circleDragSelection(2700, 0.2 * TAU, 3000)).toEqual({ start: 2700, end: 300 })
  })

  it('CircularMap passes the topology', () => {
    const src = readFileSync(new URL('./CircularMap.tsx', import.meta.url), 'utf8')
    expect(src).toContain('circleDragSelection(startBp, acc, seqLen, isCircular)')
    expect(src).toMatch(/const isCircular = !!useSequenceData\(\)\?\.circular/)
  })
})

describe('Linear Map drag selects the bases under the cursor (map-11)', () => {
  it('a position inside base k belongs to base k (floor), as the drawing puts base k between bpToX(k) and bpToX(k + 1)', () => {
    const view = { viewStartBp: 0, pxPerBp: 10, widthPx: 1000 }
    const x = bpToX(42, view) + 7 // in the right part of base 42
    expect(Math.floor(xToBp(x, view))).toBe(42)
    expect(Math.round(xToBp(x, view))).toBe(43) // what the old rounding gave
    expect(linearSrc).toMatch(/const clampBp = \(bp: number\) => Math\.max\(0, Math\.min\(seqLen - 1, Math\.floor\(bp\)\)\)/)
  })
})

describe('Linear Map wiring', () => {
  it('a length change keeps zoom and position (map-10): the fit is keyed on width and first load, not on every length', () => {
    expect(linearSrc).not.toMatch(/const seqKey = `\$\{seqLen\}:\$\{size\.width\}`/)
    expect(linearSrc).toMatch(/fitWidth\.current === size\.width && fittedLen\.current > 0/)
  })

  it('rows below the panel height can be scrolled to (map-13)', () => {
    const panel = linearSrc.slice(linearSrc.indexOf('const panelStyle'))
    expect(panel).toMatch(/overflowY: 'auto'/)
    expect(panel).not.toMatch(/^\s*overflow: 'hidden',/m)
  })

  it('a feature name is placed on the visible part of the block (map-14)', () => {
    expect(linearSrc).toMatch(/const visX0 = Math\.max\(x0, 0\)/)
    expect(linearSrc).toMatch(/fitLabel\(ann\.name, Math\.max\(0, visX1 - visX0\)\)/)
    expect(linearSrc).not.toContain('x={x0 + 5}')
  })
})

describe('pick a primer from the map (map-19)', () => {
  it('a click on a non-primer feature is swallowed while picking, as the Sequence Map does', () => {
    const src = readFileSync(new URL('./primerPickMode.ts', import.meta.url), 'utf8')
    const fn = src.slice(src.indexOf('export function tryPickFromAnnotation'), src.indexOf('export function beginPickPrimer'))
    expect(fn).toMatch(/if \(!active\) return false/)
    expect(fn).not.toMatch(/if \(!isPrimerAnnotation\(ann\)\) return false/)
    expect(fn.trim().endsWith('return true\n}') || /return true\s*\}\s*(\/\*\*[\s\S]*)?$/.test(fn)).toBe(true)
  })
})
