// The size of a user-resizable panel: clamped to what fits on screen, and remembered between
// sessions. Pure, so the rule can be asserted without mounting anything (the components that use
// it reach the OVE store, which the node test environment cannot load).
//
// WHY A CLAMP ON READ AND NOT ONLY ON WRITE: a size is stored on one screen and restored on
// another. A dialog remembered at 1600x1000 on the lab monitor would open larger than a 1366x768
// laptop screen, i.e. with its buttons off the bottom edge and no way to grab a corner. So the
// stored value is a wish, and what is applied is the wish intersected with the current viewport.

export interface BoxSize {
  w: number
  h: number
}

export interface BoxLimits {
  minW: number
  minH: number
  /** Viewport, minus whatever margin the surrounding layout needs. */
  maxW: number
  maxH: number
}

export function clampBoxSize(size: BoxSize, lim: BoxLimits): BoxSize {
  // The floor wins over the ceiling: on a viewport smaller than the minimum, a box at its minimum
  // and partly off-screen is still usable, while one shrunk below it is not.
  return {
    w: Math.round(Math.max(lim.minW, Math.min(lim.maxW, size.w))),
    h: Math.round(Math.max(lim.minH, Math.min(lim.maxH, size.h))),
  }
}

/** Reads a remembered size; returns null when there is none, or when what is stored is not one. */
export function readBoxSize(key: string, storage?: Pick<Storage, 'getItem'>): BoxSize | null {
  const store = storage ?? safeStorage()
  if (!store) return null
  try {
    const raw = store.getItem(key)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<BoxSize> | null
    if (!v || !Number.isFinite(v.w) || !Number.isFinite(v.h)) return null
    if ((v.w as number) <= 0 || (v.h as number) <= 0) return null
    return { w: v.w as number, h: v.h as number }
  } catch {
    return null
  }
}

export function writeBoxSize(key: string, size: BoxSize, storage?: Pick<Storage, 'setItem'>): void {
  const store = storage ?? safeStorage()
  if (!store) return
  try {
    store.setItem(key, JSON.stringify({ w: Math.round(size.w), h: Math.round(size.h) }))
  } catch {
    /* a full or disabled storage must not break a resize */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
