// The border between two areas of a window, which the mouse can drag (and the arrow keys move): the first area takes `share` of the container, the second the rest. ONE handle for every window with several areas.
// The drag runs through useDragGesture, which releases its listeners if the window closes in the middle of it. A double click puts the border back to its first place. The chosen share is kept by the
// caller (useStoredShare, in the window's own local storage key), so the split a user chose is the one the window opens with next time.
import { useEffect, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import { clampShare, parseShare, shareAfterDrag, shareAfterKey } from './splitShare'

/** The share kept under `storageKey` (a stored wish, clamped to what is allowed), with the setter that stores it. */
export function useStoredShare(storageKey: string, initial: number): [number, (share: number) => void] {
  const [share, setShare] = useState<number>(() => {
    try {
      return parseShare(globalThis.localStorage?.getItem(storageKey) ?? null, initial)
    } catch {
      return clampShare(initial)
    }
  })
  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(storageKey, String(share))
    } catch {
      /* storage may be unavailable; the split then lasts for this window */
    }
  }, [storageKey, share])
  return [share, (next) => setShare(clampShare(next))]
}

const thickness = 9

export default function SplitHandle({
  direction,
  share,
  onShare,
  containerRef,
  resetShare,
  label,
}: {
  /** 'col': a vertical bar between two areas side by side; 'row': a horizontal bar between two stacked areas. */
  direction: 'col' | 'row'
  share: number
  onShare: (share: number) => void
  /** The container of the two areas, measured when a drag starts. */
  containerRef: RefObject<HTMLElement | null>
  /** The share a double click returns to. */
  resetShare: number
  /** What the border divides, for the tooltip and for screen readers. */
  label: string
}) {
  const startDrag = useDragGesture()
  const [active, setActive] = useState(false)
  const [hover, setHover] = useState(false)
  const onDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    const box = containerRef.current?.getBoundingClientRect()
    const size = box ? (direction === 'col' ? box.width : box.height) : 0
    const from = share
    setActive(true)
    startDrag(e, { onMove: (dx, dy) => onShare(shareAfterDrag(from, direction === 'col' ? dx : dy, size)), onEnd: () => setActive(false) })
  }
  const onKey = (e: ReactKeyboardEvent) => {
    const next = shareAfterKey(share, e.key, direction)
    if (next === null) return
    e.preventDefault()
    onShare(next)
  }
  const lit = active || hover
  const style: CSSProperties =
    direction === 'col'
      ? { flex: `0 0 ${thickness}px`, cursor: 'col-resize', alignSelf: 'stretch' }
      : { flex: `0 0 ${thickness}px`, cursor: 'row-resize', width: '100%' }
  return (
    <div
      role="separator"
      aria-orientation={direction === 'col' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      title={`Drag to resize ${label}; double-click to reset`}
      data-split-handle={direction}
      style={{ ...style, position: 'relative', userSelect: 'none', touchAction: 'none' }}
      onMouseDown={onDown}
      onDoubleClick={() => onShare(resetShare)}
      onKeyDown={onKey}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <span
        aria-hidden
        style={{
          position: 'absolute',
          background: lit ? '#48aff0' : 'rgba(255,255,255,0.16)',
          ...(direction === 'col' ? { left: (thickness - 2) / 2, top: 0, bottom: 0, width: lit ? 3 : 2 } : { top: (thickness - 2) / 2, left: 0, right: 0, height: lit ? 3 : 2 }),
          borderRadius: 2,
        }}
      />
    </div>
  )
}
