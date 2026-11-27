// Multi-window (BL-01) — a floating MDI child window: a title bar showing the
// document's FILE NAME (drag the window by it, like a native Windows program) plus
// minimize / close, and a bottom-right resize grip. Self-contained (no deps; React
// pinned 18.3.1). The workspace positions these; the shared top menu bar (acting on
// the focused window) lives above them, not inside each window.
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import ResizeGrip from '../ui/ResizeGrip'

export interface WindowGeometry {
  x: number
  y: number
  w: number
  h: number
}

interface DocWindowProps {
  title: string
  geometry: WindowGeometry
  z: number
  focused: boolean
  minimized: boolean
  maximized: boolean
  onGeometry: (g: WindowGeometry) => void
  onFocus: () => void
  onToggleMinimize: () => void
  onToggleMaximize: () => void
  onClose?: () => void
  /** Temporarily hide the window without unmounting it (e.g. while the user picks a primer on the
   *  map underneath). Keeps its state/geometry so it reappears exactly as it was. */
  hidden?: boolean
  /** Completely covered by a maximized window above it (`coveredWindowIds`): not painted (`visibility: hidden`), but laid out, measured and scrolled as before. */
  covered?: boolean
  /** Unsaved changes: drawn as a dot after the title, never as words (2026-10-10). */
  dirty?: boolean
  children: ReactNode
}

const MIN_W = 340
// OVE's chrome (toolbar + map tabs + bottom status bar) won't shrink below ~430px total
// before its status bar clips (author-measured; it's OVE's intrinsic min, only removable
// via a bundle patch). Floor the window there.
const MIN_H = 430

// Keep at least this much of the title bar reachable when dragged toward an edge, so
// a window can never be lost off-canvas (author 2026-07-14: a window dragged above the
// top bar became unclickable / trapped).
const MIN_VISIBLE = 90

// issue #22: a maximized window only "tears off" (un-maximizes) once the pointer has actually
// MOVED this far — a plain click on the title bar must NOT exit fullscreen (that's what the
// maximize button / double-click are for). Also the min travel before a normal drag commits.
const DRAG_THRESHOLD = 4

// Start a pointer gesture that reports the TOTAL delta from where the mouse went down.
// The caller snapshots the geometry AT gesture start (g0) and applies g0 + total delta, so the
// window never depends on a stale mid-drag geometry closure (the earlier bug: incremental deltas
// against a stale g made windows snap back). onEnd fires on release. The mechanics now live in
// util/dragGesture, shared with the maps, the designer and the enzyme builder — and via
// useDragGesture the listeners are also released if the window unmounts mid-drag.

export default function DocWindow({
  title,
  geometry,
  z,
  focused,
  minimized,
  maximized,
  onGeometry,
  onFocus,
  onToggleMinimize,
  onToggleMaximize,
  onClose,
  hidden,
  covered,
  dirty,
  children,
}: DocWindowProps) {
  const g = geometry
  const winRef = useRef<HTMLDivElement>(null)
  // The CURRENT maximized state for a running drag. A press on a minimized strip raises the window, and the same press can restore it
  // MAXIMIZED; the floating drag that press started must then stop writing left/top, or the maximized window stays shifted on the canvas
  // (React does not rewrite left: 0 it already rendered; whole-app review, workspace-windows-01).
  const maximizedNow = useRef(maximized)
  maximizedNow.current = maximized
  const startDrag = useDragGesture()
  const beginGesture = (e: ReactMouseEvent, onDelta: (dx: number, dy: number) => void, onEnd?: () => void) =>
    startDrag(e, { onMove: onDelta, onEnd })
  // OVE re-measures on WINDOW resize, not on container resize — so growing this window
  // (drag-resize OR maximize) doesn't reflow the editor inside on its own. Nudge OVE
  // (and any window-resize listener) to re-fill this window's new size. OVE debounces
  // its resize handler, so firing per size change is fine.
  useEffect(() => {
    window.dispatchEvent(new Event('resize'))
  }, [g.w, g.h, minimized, maximized])

  // Snapshot geometry at gesture start (g0), then apply g0 + TOTAL delta each move.
  // Dragging is disabled while maximized (the window is pinned to the canvas).
  //
  // Two guards (author 2026-07-14):
  //   1. CLAMP to the canvas so the window can't be dragged out of reach — the title
  //      bar's top never goes above the canvas (y >= 0) and always keeps MIN_VISIBLE px
  //      horizontally + its title height vertically on-screen.
  //   2. AERO-SNAP: if dragged up against the top edge (intended y < 0), maximize on
  //      release.
  const onDragTitle = (e: ReactMouseEvent) => {
    // `geometry` still holds the pre-maximize FLOATING size even while maximized (maximize
    // never touches it), so it is the size to restore to.
    const g0 = geometry
    // Canvas = window div's parent (title → window → canvas). Measured at gesture start.
    const canvas = (e.currentTarget as HTMLElement).parentElement?.parentElement
    const cw = canvas?.clientWidth ?? Infinity
    const ch = canvas?.clientHeight ?? Infinity
    const minX = -(g0.w - MIN_VISIBLE)
    const maxX = cw - MIN_VISIBLE
    const maxY = ch - 30 // keep the 30px title bar within the canvas bottom
    const clampX = (x: number) => Math.min(maxX, Math.max(minX, x))
    const clampY = (y: number) => Math.min(maxY, Math.max(0, y))

    // FB-30: dragging a MAXIMIZED window "tears it off" — restore it to its pre-maximize
    // floating size UNDER the cursor, then follow the pointer (Windows aero-restore). issue #22:
    // this must NOT fire on a mere click — only once the pointer has moved past DRAG_THRESHOLD.
    if (maximized) {
      let torn = false
      let baseX = 0
      let lastX = g0.x
      let lastY = g0.y
      beginGesture(
        e,
        (dx, dy) => {
          if (!torn) {
            if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return // just a click → stay maximized
            torn = true
            const fx = Number.isFinite(cw) && cw > 0 ? e.clientX / cw : 0.5
            baseX = clampX(Math.round(e.clientX - fx * g0.w))
            lastX = clampX(baseX + dx)
            lastY = clampY(dy)
            // ONE React commit for the whole tear-off: un-maximize AND land the window under the
            // cursor together, so the restore does not first paint it at its old floating position.
            onToggleMaximize() // maximized -> false (restores the floating geometry)
            onGeometry({ ...g0, x: lastX, y: lastY })
            return
          }
          // issue #87: from here on the window is an ordinary floating window, so it moves the way
          // an ordinary drag moves it — left/top written straight to the DOM, React state committed
          // ONCE on release. This branch used to call onGeometry on EVERY mousemove, re-rendering
          // the window and the OVE editor inside it per pointer move; that is why a window dragged
          // off fullscreen lagged while the same window, dragged again, was smooth.
          lastX = clampX(baseX + dx)
          lastY = clampY(dy)
          const w = winRef.current
          if (w) {
            w.style.left = `${lastX}px`
            w.style.top = `${lastY}px`
          }
        },
        () => {
          if (torn) onGeometry({ ...g0, x: lastX, y: lastY }) // commit the final position once
        },
      )
      return
    }

    // issue #24: move the window by writing left/top DIRECTLY to the DOM during the drag, so the
    // heavy OVE editor inside doesn't re-render on every mousemove (that was the lag). React
    // state is committed ONCE on release. Aero-snap to the top edge still fires on release.
    const win = winRef.current
    let snapTop = false
    let lastX = g0.x
    let lastY = g0.y
    let moved = false
    beginGesture(
      e,
      (dx, dy) => {
        if (maximizedNow.current) return // the press restored the window maximized: nothing to move
        if (!moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return
        moved = true
        const intendedY = g0.y + dy
        snapTop = intendedY < 0
        lastX = clampX(g0.x + dx)
        lastY = clampY(intendedY)
        if (win) {
          win.style.left = `${lastX}px`
          win.style.top = `${lastY}px`
        }
      },
      () => {
        if (maximizedNow.current) return
        if (moved) onGeometry({ ...g0, x: lastX, y: lastY }) // commit final position once
        if (snapTop) onToggleMaximize()
      },
    )
  }
  // Snapshotted when the grip is pressed; the grip reports ABSOLUTE deltas, so every move of one
  // gesture applies to this same starting geometry.
  const resizeFrom = useRef<WindowGeometry>(geometry)

  const btn = (label: string, onClick: () => void, title2: string) => (
    <button
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      title={title2}
      style={{
        width: 22,
        height: 18,
        border: 'none',
        borderRadius: 3,
        background: 'transparent',
        color: '#e8ecf2',
        cursor: 'pointer',
        font: '13px/1 monospace',
      }}
    >
      {label}
    </button>
  )

  return (
    <div
      ref={winRef}
      onMouseDown={onFocus}
      style={{
        position: 'absolute',
        // Maximized: pin to the workspace canvas (which is position:relative). Otherwise
        // use the stored floating geometry, preserved so Restore returns to it. Top is
        // clamped to >=0 even at render so a previously-trapped window (dragged above the
        // top before the drag-clamp existed) reappears in reach.
        left: maximized ? 0 : g.x,
        top: maximized ? 0 : Math.max(0, g.y),
        width: maximized ? '100%' : g.w,
        height: maximized ? '100%' : minimized ? 30 : g.h,
        zIndex: z,
        display: hidden ? 'none' : 'flex',
        // nothing of a window under a maximized one can be seen, so nothing of it is painted (coveredWindowIds, issues #193 to #195)
        visibility: covered ? 'hidden' : undefined,
        flexDirection: 'column',
        border: `1px solid ${focused ? '#4a90d9' : 'rgba(255,255,255,0.14)'}`,
        borderRadius: maximized ? 0 : 6,
        overflow: 'hidden',
        background: '#1b1f26',
        boxShadow: focused ? '0 8px 28px rgba(0,0,0,0.55)' : '0 3px 12px rgba(0,0,0,0.4)',
      }}
    >
      {/* Title bar: FILE NAME + drag handle + minimize / maximize / close. issue #27: clearly set
          apart from the body (gradient, accent bar when focused, bottom border) with a grip
          glyph so it's obvious this is the draggable zone. Double-click toggles maximize. */}
      <div
        onMouseDown={onDragTitle}
        onDoubleClick={onToggleMaximize}
        style={{
          height: 32,
          flex: '0 0 auto',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '0 6px 0 8px',
          cursor: maximized ? 'default' : 'move',
          userSelect: 'none',
          background: focused
            ? 'linear-gradient(180deg, #3a4a63 0%, #30405a 100%)'
            : 'linear-gradient(180deg, #2a3039 0%, #242a33 100%)',
          borderBottom: '1px solid rgba(0,0,0,0.45)',
          boxShadow: focused ? 'inset 0 2px 0 #4a90d9' : 'inset 0 1px 0 rgba(255,255,255,0.05)',
          color: '#e8ecf2',
          font: '12px system-ui, sans-serif',
        }}
      >
        {/* drag-grip affordance */}
        <span aria-hidden style={{ color: focused ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.3)', fontSize: 13, letterSpacing: -1, lineHeight: 1 }}>⠿</span>
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: focused ? 700 : 500 }}>
          {title || '(untitled)'}
        </span>
        {/* OUTSIDE the ellipsized span, so a long title cannot cut the dot away. */}
        {dirty && <span className="app-dirty-dot" title="Unsaved changes" aria-label="Unsaved changes">●</span>}
        {btn('_', onToggleMinimize, minimized ? 'Restore' : 'Minimize')}
        {btn(maximized ? '❐' : '□', onToggleMaximize, maximized ? 'Restore' : 'Maximize')}
        {onClose && btn('✕', onClose, 'Close')}
      </div>

      {/* Body (the editor pane). The `dw-pane` class forces the OVE editor tree to fill this
          height (index.css) so OVE's ResizeObserver sees height changes and reflows on resize.
          Minimizing HIDES it and must never unmount it: a tool window keeps its state in the
          component (the alignment window's reads, ticks and result), and unmounting threw all of
          it away on restore without a word (UX review 09.10.2026). The resize nudge above runs on
          restore, so OVE re-measures. */}
      <div
        className="dw-pane"
        style={{ flex: 1, minHeight: 0, position: 'relative', background: '#12151a', display: minimized ? 'none' : undefined }}
      >
        {children}
      </div>

      {/* Bottom-right resize grip — not while maximized (fixed to the canvas). Shared with the
          resizable dialogs (src/ui/ResizeGrip.tsx), so there is ONE grip and not two that drift. */}
      {!minimized && !maximized && (
        <ResizeGrip
          onStart={() => {
            resizeFrom.current = geometry
          }}
          onResize={(dx, dy) => {
            const g0 = resizeFrom.current
            onGeometry({ ...g0, w: Math.max(MIN_W, g0.w + dx), h: Math.max(MIN_H, g0.h + dy) })
          }}
        />
      )}
    </div>
  )
}
