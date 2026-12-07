// The share of a container that the first of two areas takes, and how a drag or a key changes it.
import { describe, expect, it } from 'vitest'
import { DEFAULT_MAX_SHARE, DEFAULT_MIN_SHARE, clampShare, parseShare, shareAfterDrag, shareAfterKey } from './splitShare'

describe('clampShare', () => {
  it('keeps a share between the limits so that no area can be dragged shut', () => {
    expect(clampShare(0.01)).toBe(DEFAULT_MIN_SHARE)
    expect(clampShare(0.99)).toBe(DEFAULT_MAX_SHARE)
    expect(clampShare(0.5)).toBe(0.5)
  })
  it('takes the fallback for a value that is not a number', () => {
    expect(clampShare(NaN, 0.2, 0.8, 0.6)).toBe(0.6)
  })
})

describe('shareAfterDrag', () => {
  it('moves by the travel of the pointer as a share of the container', () => {
    expect(shareAfterDrag(0.5, 100, 1000)).toBeCloseTo(0.6, 9)
    expect(shareAfterDrag(0.5, -250, 1000)).toBeCloseTo(0.25, 9)
  })
  it('stops at the limits and ignores a container with no size', () => {
    expect(shareAfterDrag(0.5, 5000, 1000)).toBe(DEFAULT_MAX_SHARE)
    expect(shareAfterDrag(0.5, -5000, 1000)).toBe(DEFAULT_MIN_SHARE)
    expect(shareAfterDrag(0.4, 100, 0)).toBe(0.4)
  })
})

describe('shareAfterKey', () => {
  it('moves with the arrows that point along the border and goes to the ends with Home and End', () => {
    expect(shareAfterKey(0.5, 'ArrowRight', 'col')).toBeCloseTo(0.52, 9)
    expect(shareAfterKey(0.5, 'ArrowLeft', 'col')).toBeCloseTo(0.48, 9)
    expect(shareAfterKey(0.5, 'ArrowDown', 'row')).toBeCloseTo(0.52, 9)
    expect(shareAfterKey(0.5, 'Home', 'col')).toBe(DEFAULT_MIN_SHARE)
    expect(shareAfterKey(0.5, 'End', 'row')).toBe(DEFAULT_MAX_SHARE)
  })
  it('answers null for a key the border does not use, and for the arrows of the other direction', () => {
    expect(shareAfterKey(0.5, 'a', 'col')).toBeNull()
    expect(shareAfterKey(0.5, 'ArrowUp', 'col')).toBeNull()
  })
})

describe('parseShare', () => {
  it('reads a stored share, clamped, and takes the fallback for nothing usable', () => {
    expect(parseShare('0.7', 0.5)).toBe(0.7)
    expect(parseShare('3', 0.5)).toBe(DEFAULT_MAX_SHARE)
    expect(parseShare('abc', 0.5)).toBe(0.5)
    expect(parseShare(null, 0.6)).toBe(0.6)
    expect(parseShare('', 0.6)).toBe(0.6)
  })
})
