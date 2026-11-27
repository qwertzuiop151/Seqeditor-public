// The bottom-right resize grip, in ONE place: the corner triangle plus the drag that reports
// ABSOLUTE deltas from the press point (via `useDragGesture`, which is also what releases the
// document listeners if the thing being resized unmounts mid-drag).
//
// It existed inline in DocWindow first. A dialog needed the same grip (the
// "Enzymes cutting here" window was a fixed size, which is wrong the moment the selected stretch
// is longer than the box), and two hand-kept copies of a cursor, a size and a gradient is how they
// start to differ.
import { useRef, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { useDragGesture } from '../util/useDragGesture'

export default function ResizeGrip({
  onStart,
  onResize,
  onEnd,
  onDoubleClick,
  title = 'Resize',
  size = 16,
  style,
}: {
  /** Snapshot whatever the deltas are applied to; runs once per gesture, before the first move. */
  onStart?: () => void
  /** Total movement since the press, in px. */
  onResize: (dx: number, dy: number) => void
  onEnd?: () => void
  /** A double click on the grip, e.g. back to the automatic size. */
  onDoubleClick?: () => void
  title?: string
  size?: number
  style?: CSSProperties
}) {
  const startDrag = useDragGesture()
  const armed = useRef(false)
  return (
    <div
      onMouseDown={(e: ReactMouseEvent) => {
        // The grip sits INSIDE the thing it resizes, and that thing usually reacts to a press of
        // its own (a window focuses and starts moving, a dialog is a click target). Grabbing the
        // corner means resizing and nothing else.
        e.stopPropagation()
        armed.current = true
        onStart?.()
        startDrag(e, {
          onMove: (dx, dy) => {
            if (armed.current) onResize(dx, dy)
          },
          onEnd: () => {
            armed.current = false
            onEnd?.()
          },
        })
      }}
      title={title}
      onDoubleClick={onDoubleClick}
      style={{
        position: 'absolute',
        right: 0,
        bottom: 0,
        width: size,
        height: size,
        cursor: 'nwse-resize',
        background:
          'linear-gradient(135deg, transparent 0 50%, rgba(255,255,255,0.35) 50% 60%, transparent 60% 70%, rgba(255,255,255,0.35) 70% 80%, transparent 80%)',
        ...style,
      }}
    />
  )
}
