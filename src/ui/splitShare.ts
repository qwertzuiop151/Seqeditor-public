// The share of a container that the first of two areas takes, and how a drag or a key changes it. Pure, so the rule is tested without a window (src/ui/SplitHandle.tsx is the handle that uses it).
// A share stays between `min` and `max` so that neither area can be dragged shut.

export const DEFAULT_MIN_SHARE = 0.18
export const DEFAULT_MAX_SHARE = 0.82

/** `share` kept within `min` and `max`; a value that is not a number becomes `fallback`. */
export function clampShare(share: number, min = DEFAULT_MIN_SHARE, max = DEFAULT_MAX_SHARE, fallback = 0.5): number {
  if (!Number.isFinite(share)) return Math.min(max, Math.max(min, fallback))
  return Math.min(max, Math.max(min, share))
}

/** The share after the pointer has travelled `travelPx` since the press (positive = towards the second area) in a container `sizePx` long. */
export function shareAfterDrag(startShare: number, travelPx: number, sizePx: number, min = DEFAULT_MIN_SHARE, max = DEFAULT_MAX_SHARE): number {
  if (!(sizePx > 0)) return clampShare(startShare, min, max)
  return clampShare(startShare + travelPx / sizePx, min, max)
}

/** The share after a key: the arrows towards the first or the second area move it by `step`, Home and End to the ends. Null for any other key. */
export function shareAfterKey(share: number, key: string, direction: 'col' | 'row', step = 0.02, min = DEFAULT_MIN_SHARE, max = DEFAULT_MAX_SHARE): number | null {
  const less = direction === 'col' ? 'ArrowLeft' : 'ArrowUp'
  const more = direction === 'col' ? 'ArrowRight' : 'ArrowDown'
  if (key === less) return clampShare(share - step, min, max)
  if (key === more) return clampShare(share + step, min, max)
  if (key === 'Home') return min
  if (key === 'End') return max
  return null
}

/** A share read back from its stored text; the `fallback` where nothing usable was stored. */
export function parseShare(text: string | null, fallback: number, min = DEFAULT_MIN_SHARE, max = DEFAULT_MAX_SHARE): number {
  if (text === null || text.trim() === '') return clampShare(fallback, min, max)
  const v = Number(text)
  return Number.isFinite(v) ? clampShare(v, min, max) : clampShare(fallback, min, max)
}
