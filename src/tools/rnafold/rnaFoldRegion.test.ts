// Which stretch of a construct the RNA folding window folds: the region it opens with, the bases the typed start and end name (over the origin on a circular construct), and the verdict before any calculation.
import { describe, expect, it } from 'vitest'
import { MAX_FOLD_LENGTH } from './foldLimits'
import { openingRegion, regionBases, regionLength, regionName, regionVerdict } from './rnaFoldRegion'

const SEQ = 'ACGTACGTAC' // positions 1..10: A C G T A C G T A C

describe('the region the window opens with', () => {
  it('is the selection, shown 1-based, or the whole construct where nothing is selected', () => {
    expect(openingRegion({ start: 411, end: 2270 }, 3000)).toEqual({ from: 412, to: 2271 })
    expect(openingRegion(null, 1860)).toEqual({ from: 1, to: 1860 })
  })
  it('keeps a selection over the origin as it is (the end lies before the start) and never leaves the construct', () => {
    expect(openingRegion({ start: 1800, end: 99 }, 2000)).toEqual({ from: 1801, to: 100 })
    expect(openingRegion({ start: 5, end: 99999 }, 100)).toEqual({ from: 6, to: 100 })
    expect(openingRegion(null, 0)).toEqual({ from: 1, to: 1 })
  })
})

describe('the bases of a region', () => {
  it('both ends are included', () => {
    expect(regionLength(10, { from: 3, to: 6 }, false)).toBe(4)
    expect(regionBases(SEQ, { from: 3, to: 6 }, false)).toBe('GTAC')
    expect(regionBases(SEQ, { from: 1, to: 10 }, false)).toBe(SEQ)
  })
  it('run over the origin on a circular construct and are empty on a linear one', () => {
    expect(regionLength(10, { from: 9, to: 2 }, true)).toBe(4)
    expect(regionBases(SEQ, { from: 9, to: 2 }, true)).toBe('ACAC')
    expect(regionLength(10, { from: 9, to: 2 }, false)).toBe(0)
    expect(regionBases(SEQ, { from: 9, to: 2 }, false)).toBe('')
  })
  it('stay inside the construct when a number is typed beyond it', () => {
    expect(regionBases(SEQ, { from: 8, to: 400 }, false)).toBe('TAC')
  })
})

describe('the verdict on a region', () => {
  it('allows a region from the shortest foldable length to the limit', () => {
    expect(regionVerdict(5000, { from: 1, to: MAX_FOLD_LENGTH }, false)).toMatchObject({ allowed: true, reason: null, length: MAX_FOLD_LENGTH })
  })
  it('refuses a region above the limit with the length and the limit in its sentence', () => {
    const v = regionVerdict(5000, { from: 1, to: MAX_FOLD_LENGTH + 1 }, false)
    expect(v.allowed).toBe(false)
    expect(v.reason).toContain((MAX_FOLD_LENGTH + 1).toLocaleString('en-US'))
    expect(v.reason).toContain(MAX_FOLD_LENGTH.toLocaleString('en-US'))
  })
  it('refuses an end before the start on a linear construct and says that only a circular one can cross its origin', () => {
    const v = regionVerdict(100, { from: 60, to: 20 }, false)
    expect(v.allowed).toBe(false)
    expect(v.reason).toMatch(/circular/)
    expect(regionVerdict(100, { from: 60, to: 20 }, true).allowed).toBe(true)
  })
  it('refuses an empty construct and too short a region, each with its reason, and has no dash in any sentence', () => {
    expect(regionVerdict(0, { from: 1, to: 1 }, false).reason).toMatch(/no sequence/)
    const short = regionVerdict(100, { from: 1, to: 3 }, false)
    expect(short.allowed).toBe(false)
    for (const r of [short.reason, regionVerdict(100, { from: 60, to: 20 }, false).reason]) expect(r).not.toMatch(/[–—]/)
  })
})

describe('the name of a folded region', () => {
  it('is the title without spaces and the positions', () => {
    expect(regionName('pDC148 final', { from: 412, to: 2271 })).toBe('pDC148_final_412-2271')
    expect(regionName('   ', { from: 1, to: 5 })).toBe('sequence_1-5')
  })
})
