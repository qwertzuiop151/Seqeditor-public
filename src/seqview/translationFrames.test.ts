// BL-17 — reading-frame model: user-frame<->OVE-key mapping and group logic.
import { describe, expect, it } from 'vitest'
import {
  ALL_FRAMES,
  BOTTOM_FRAMES,
  TOP_FRAMES,
  activeFrameCount,
  allFramesActive,
  anyFrameActive,
  oveKeyToUserFrame,
  userFrameToOveKey,
} from './translationFrames'

describe('frame key mapping', () => {
  it('maps user frames 1-3 to forward OVE keys and 4-6 to reverse keys', () => {
    expect(userFrameToOveKey(1)).toBe('1')
    expect(userFrameToOveKey(2)).toBe('2')
    expect(userFrameToOveKey(3)).toBe('3')
    expect(userFrameToOveKey(4)).toBe('-1')
    expect(userFrameToOveKey(5)).toBe('-2')
    expect(userFrameToOveKey(6)).toBe('-3')
  })

  it('round-trips OVE key -> user frame', () => {
    for (let n = 1; n <= 6; n++) {
      expect(oveKeyToUserFrame(userFrameToOveKey(n))).toBe(n)
    }
  })

  it('throws on an out-of-range frame', () => {
    expect(() => userFrameToOveKey(0)).toThrow()
    expect(() => userFrameToOveKey(7)).toThrow()
  })

  it('groups: top = forward 1-3, bottom = reverse 4-6, all = 6', () => {
    expect(TOP_FRAMES).toEqual(['1', '2', '3'])
    expect(BOTTOM_FRAMES).toEqual(['-1', '-2', '-3'])
    expect(ALL_FRAMES).toHaveLength(6)
  })
})

describe('group activation logic', () => {
  it('allFramesActive is true only when every key in the group is on', () => {
    expect(allFramesActive({ '1': true, '2': true, '3': true }, TOP_FRAMES)).toBe(true)
    expect(allFramesActive({ '1': true, '2': true }, TOP_FRAMES)).toBe(false)
    expect(allFramesActive({}, TOP_FRAMES)).toBe(false)
  })

  it('anyFrameActive reflects at least one active frame', () => {
    expect(anyFrameActive({ '-2': true })).toBe(true)
    expect(anyFrameActive({})).toBe(false)
    expect(anyFrameActive({ '1': false })).toBe(false)
  })

  it('activeFrameCount counts only true frames', () => {
    expect(activeFrameCount({ '1': true, '2': false, '-3': true })).toBe(2)
    expect(activeFrameCount({})).toBe(0)
  })
})
