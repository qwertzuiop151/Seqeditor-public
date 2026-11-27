// Guards for the size rule behind every resizable panel: a remembered size is a WISH, and what is
// applied is that wish intersected with the screen actually in front of the user.
import { describe, it, expect } from 'vitest'
import { clampBoxSize, readBoxSize, writeBoxSize } from './resizableBox'

const lim = { minW: 480, minH: 360, maxW: 1200, maxH: 800 }

describe('clampBoxSize', () => {
  it('leaves a size that already fits alone', () => {
    expect(clampBoxSize({ w: 900, h: 600 }, lim)).toEqual({ w: 900, h: 600 })
  })

  it('shrinks a size remembered from a bigger screen', () => {
    expect(clampBoxSize({ w: 1600, h: 1000 }, lim)).toEqual({ w: 1200, h: 800 })
  })

  it('keeps the minimum even when the viewport is smaller than it', () => {
    // Partly off-screen but still operable beats collapsed to nothing.
    expect(clampBoxSize({ w: 100, h: 100 }, { ...lim, maxW: 300, maxH: 200 })).toEqual({ w: 480, h: 360 })
  })
})

describe('readBoxSize / writeBoxSize', () => {
  const mem = () => {
    const m = new Map<string, string>()
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      raw: m,
    }
  }

  it('round-trips a size', () => {
    const s = mem()
    writeBoxSize('k', { w: 901.4, h: 600.6 }, s)
    expect(readBoxSize('k', s)).toEqual({ w: 901, h: 601 })
  })

  it('returns null rather than a broken size', () => {
    const s = mem()
    expect(readBoxSize('k', s)).toBeNull()
    s.raw.set('k', 'not json')
    expect(readBoxSize('k', s)).toBeNull()
    s.raw.set('k', '{"w":0,"h":500}')
    expect(readBoxSize('k', s)).toBeNull()
    s.raw.set('k', '{"h":500}')
    expect(readBoxSize('k', s)).toBeNull()
  })
})
