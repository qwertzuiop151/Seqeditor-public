// Issue #254 — global manual UI scaling (70% to 150%, persisted in localStorage, applied via Electron webFrame.setZoomFactor).
export const MIN_UI_SCALE = 0.7
export const MAX_UI_SCALE = 1.5
export const UI_SCALE_STEP = 0.1
export const DEFAULT_UI_SCALE = 1.0

const STORAGE_KEY = 'seqeditor.uiScale.v1'

interface NativeZoom {
  setZoomFactor?: (factor: number) => void
  getZoomFactor?: () => number
}

const nativeZoom = (): NativeZoom | undefined =>
  (globalThis as unknown as { seqEditorNative?: NativeZoom }).seqEditorNative

const listeners = new Set<() => void>()

export function clampUiScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_UI_SCALE
  const clamped = Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, value))
  return Math.round(clamped * 100) / 100
}

export function formatUiScale(scale: number): string {
  return `${Math.round(clampUiScale(scale) * 100)}%`
}

export function readUiScale(): number {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_UI_SCALE
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clampUiScale(parsed) : DEFAULT_UI_SCALE
  } catch {
    return DEFAULT_UI_SCALE
  }
}

let currentScale: number = readUiScale()

export function getUiScale(): number {
  return currentScale
}

export function applyUiScale(scale: number): number {
  const next = clampUiScale(scale)
  currentScale = next
  const bridge = nativeZoom()
  if (bridge?.setZoomFactor) {
    bridge.setZoomFactor(next)
  } else if (typeof document !== 'undefined' && document.documentElement) {
    ;(document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom = next === 1 ? '' : String(next)
  }
  return next
}

export function setUiScale(scale: number): number {
  const next = applyUiScale(scale)
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(next))
  } catch {
    /* keep in-memory scale if storage is unavailable */
  }
  for (const fn of listeners) fn()
  return next
}

export function stepUiScale(delta: number): number {
  return setUiScale(currentScale + delta)
}

export function subscribeUiScale(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
