// Shared cursor-anchored hover tooltip for ALL THREE views: the
// custom Circular/Linear maps drive it directly; the OVE Sequence Map drives it
// via SequenceMapTooltip (event delegation). One styled component so the hover
// looks and reads identically everywhere — unlike OVE's native <title>, this can
// be styled (bigger/bold name) and shows with a short delay.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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

/**
 * The box every cursor-anchored tooltip of the maps is drawn in: the feature hover tooltip and the
 * selection length while dragging (issue #223) share its look and its placement, so they read the same.
 */
export function CursorTooltip({ clientX, clientY, children }: { clientX: number; clientY: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  // FB-33: viewport-aware placement. Default is below-right of the cursor; when that would
  // run off the right/bottom edge we flip to the left/above, then clamp to the margin, so
  // the tooltip is never clipped by the viewport. Measured in useLayoutEffect (before paint)
  // so the corrected position is the first thing shown — no flash at the naive spot. It runs after
  // every render because the content's size can change as well as the cursor (a longer number).
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const gap = 14
    const margin = 8
    let left = clientX + gap
    let top = clientY + gap
    if (left + width + margin > window.innerWidth) left = clientX - gap - width
    if (left < margin) left = margin
    if (top + height + margin > window.innerHeight) top = clientY - gap - height
    if (top < margin) top = margin
    setPos((p) => (p.left === left && p.top === top ? p : { left, top }))
  })
  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        left: pos.left,
        top: pos.top,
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
