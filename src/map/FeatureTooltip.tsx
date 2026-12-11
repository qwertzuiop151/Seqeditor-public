// Shared cursor-anchored hover tooltip for ALL THREE views: the
// custom Circular/Linear maps drive it directly; the OVE Sequence Map drives it
// via SequenceMapTooltip (event delegation). One styled component so the hover
// looks and reads identically everywhere — unlike OVE's native <title>, this can
// be styled (bigger/bold name) and shows with a short delay.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { MapAnnotation } from './annotations'

export interface HoverState {
  ann: MapAnnotation
  clientX: number
  clientY: number
}

/**
 * A hover value held OUTSIDE the map (performance review 04.11.2026): kept as state in the map, every mouse move
 * over an annotation re-rendered the whole map (every arc, label and cut site). The map now only writes here
 * (`set`, stable) and `<HoverTooltip>` alone re-renders.
 */
export interface HoverStore {
  set: (h: HoverState | null) => void
  get: () => HoverState | null
  subscribe: (fn: () => void) => () => void
}
export function createHoverStore(): HoverStore {
  let value: HoverState | null = null
  const subs = new Set<() => void>()
  return {
    set: (h) => {
      if (h === value || (h == null && value == null)) return
      value = h
      for (const fn of subs) fn()
    },
    get: () => value,
    subscribe: (fn) => {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}
/** One store per map instance, stable across renders. */
export function useHoverStore(): HoverStore {
  const ref = useRef<HoverStore | null>(null)
  if (!ref.current) ref.current = createHoverStore()
  return ref.current
}
/** The tooltip, reading the store; the only part that re-renders on hover. */
export function HoverTooltip({ store }: { store: HoverStore }) {
  const [hover, setHover] = useState<HoverState | null>(store.get())
  useEffect(() => store.subscribe(() => setHover(store.get())), [store])
  return <FeatureTooltip hover={hover} />
}

/** Shared visual style for cursor-anchored tooltips (feature hover + selection drag badge). */
export const CURSOR_TOOLTIP_STYLE: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  // FB-12: above the MDI DocWindows (topZ climbs unbounded) so the hover tooltip
  // is never covered by a window.
  zIndex: 100000,
  pointerEvents: 'none',
  maxWidth: 320,
  padding: '8px 11px',
  borderRadius: 5,
  background: 'rgba(24,28,34,0.97)',
  color: '#f5f7fa',
  border: '1px solid rgba(255,255,255,0.16)',
  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
  font: '12px/1.4 system-ui, sans-serif',
  willChange: 'transform',
}

/** Pure viewport-aware placement (FB-33): below-right of cursor, flipping left/above near edges. */
export function computeCursorTooltipPosition(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  winW: number,
  winH: number,
): { left: number; top: number } {
  const gap = 14
  const margin = 8
  let left = clientX + gap
  let top = clientY + gap
  if (left + width + margin > winW) left = clientX - gap - width
  if (left < margin) left = margin
  if (top + height + margin > winH) top = clientY - gap - height
  if (top < margin) top = margin
  return { left, top }
}

/**
 * The box every cursor-anchored tooltip of the maps is drawn in: the feature hover tooltip and the
 * selection length while dragging (issue #223) share its look and its placement, so they read the same.
 */
export function CursorTooltip({ clientX, clientY, children }: { clientX: number; clientY: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const sizeRef = useRef<{ width: number; height: number }>({ width: 180, height: 34 })

  // Observe box size asynchronously (ResizeObserver) instead of calling getBoundingClientRect() in
  // useLayoutEffect on every mousemove, which forced synchronous full-page reflows during drags (#234).
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0]
      if (box) {
        sizeRef.current = { width: box.inlineSize, height: box.blockSize }
      } else {
        const cr = entries[0]?.contentRect
        if (cr) sizeRef.current = { width: cr.width + 22, height: cr.height + 16 }
      }
      const { left, top } = computeCursorTooltipPosition(
        clientX,
        clientY,
        sizeRef.current.width,
        sizeRef.current.height,
        window.innerWidth,
        window.innerHeight,
      )
      el.style.transform = `translate3d(${left}px, ${top}px, 0)`
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [clientX, clientY])

  const { left, top } = computeCursorTooltipPosition(
    clientX,
    clientY,
    sizeRef.current.width,
    sizeRef.current.height,
    typeof window !== 'undefined' ? window.innerWidth : 1920,
    typeof window !== 'undefined' ? window.innerHeight : 1080,
  )
  return (
    <div
      ref={ref}
      style={{
        ...CURSOR_TOOLTIP_STYLE,
        transform: `translate3d(${left}px, ${top}px, 0)`,
      }}
    >
      {children}
    </div>
  )
}

export default function FeatureTooltip({ hover }: { hover: HoverState | null }) {
  if (!hover) return null
  const { ann } = hover
  const start = ann.start + 1
  const end = ann.end + 1
  const length = ann.wraps ? undefined : ann.end - ann.start + 1
  const row = (label: string, value: string) => (
    <div style={{ display: 'flex', gap: 6 }}>
      <span style={{ opacity: 0.55, flex: '0 0 auto' }}>{label}</span>
      <span>{value}</span>
    </div>
  )
  return (
    <CursorTooltip clientX={hover.clientX} clientY={hover.clientY}>
      {/* Name — bigger + bold, with the type's colour swatch. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
        <span
          style={{
            display: 'inline-block',
            width: 11,
            height: 11,
            borderRadius: 2,
            background: ann.color,
            flex: '0 0 auto',
          }}
        />
        <span style={{ fontSize: 15, fontWeight: 700, wordBreak: 'break-word' }}>
          {ann.name || '(unnamed)'}
        </span>
      </div>
      {row('Type', ann.type)}
      {row('Start', String(start))}
      {row('End', String(end))}
      {length != null && row('Length', `${length} bp`)}
      {row('Strand', ann.forward ? 'forward (+)' : 'reverse (-)')}
      {ann.wraps && row('', 'wraps origin')}
      {ann.notes && ann.notes.length > 0 && (
        <div style={{ marginTop: 5, paddingTop: 5, borderTop: '1px solid rgba(255,255,255,0.12)' }}>
          {ann.notes.map((n, i) => (
            <div key={i} style={{ opacity: 0.9, whiteSpace: 'normal', wordBreak: 'break-word' }}>
              {n}
            </div>
          ))}
        </div>
      )}
    </CursorTooltip>
  )
}
