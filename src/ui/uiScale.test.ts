// Issue #254: manual global UI scaling clamps to 70%..150%, formats percentages, persists to localStorage, and forwards to Electron's webFrame.setZoomFactor.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_UI_SCALE, MAX_UI_SCALE, MIN_UI_SCALE, UI_SCALE_STEP, clampUiScale, formatUiScale, getUiScale, readUiScale, setUiScale, stepUiScale } from './uiScale'

describe('global manual UI scaling (issue #254)', () => {
  const zoomCalls: number[] = []
  const store = new Map<string, string>()

  beforeEach(() => {
    zoomCalls.length = 0
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
    })
    vi.stubGlobal('seqEditorNative', {
      setZoomFactor: (f: number) => zoomCalls.push(f),
    })
    setUiScale(DEFAULT_UI_SCALE)
    zoomCalls.length = 0
  })

  it('clamps and formats scale values cleanly', () => {
    expect(clampUiScale(0.2)).toBe(MIN_UI_SCALE)
    expect(clampUiScale(3.0)).toBe(MAX_UI_SCALE)
    expect(clampUiScale(1.1000000000000001)).toBe(1.1)
    expect(formatUiScale(0.9)).toBe('90%')
    expect(formatUiScale(1.2)).toBe('120%')
  })

  it('steps scale up and down, persists it, and forwards to native setZoomFactor', () => {
    stepUiScale(UI_SCALE_STEP)
    expect(getUiScale()).toBe(1.1)
    expect(readUiScale()).toBe(1.1)
    expect(zoomCalls).toEqual([1.1])

    stepUiScale(-UI_SCALE_STEP * 2)
    expect(getUiScale()).toBe(0.9)
    expect(readUiScale()).toBe(0.9)
    expect(zoomCalls).toEqual([1.1, 0.9])

    setUiScale(DEFAULT_UI_SCALE)
    expect(getUiScale()).toBe(1)
  })
})
