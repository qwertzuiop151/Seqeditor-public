// One figure of the RNA folding window: the SVG text of rnaFoldSvg.ts shown at the width of its card. A structure drawing can be magnified (the mouse wheel zooms at the pointer, a drag moves it, a double click shows
// the whole drawing): at 2,000 bases the letters of a drawing that fits the card are far too small to read. The markup is set once per change of the figure and the zoom only changes the view box, so a drag does
// not rebuild thousands of elements. The view goes back to the whole figure when `resetKey` changes (a new result).
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useDragGesture } from '../../util/useDragGesture'
import { fullView, isZoomed, panView, zoomView, type ViewBox } from './rnaFigureView'
import type { FigureSvg } from './rnaFoldSvg'

export default function RnaFigure({ figure, label, interactive = false, resetKey, fit = 'width' }: { figure: FigureSvg; label: string; interactive?: boolean; resetKey?: unknown; fit?: 'width' | 'box' }) {
  const box = useRef<HTMLDivElement>(null)
  const frame = { width: figure.width, height: figure.height }
  const [view, setView] = useState<ViewBox>(() => fullView(frame))
  const [dragging, setDragging] = useState(false)
  const startDrag = useDragGesture()
  const zoomed = isZoomed(view, frame)

  useEffect(() => {
    setView(fullView({ width: figure.width, height: figure.height }))
  }, [resetKey, figure.width, figure.height])

  // the markup is replaced when the figure changes: the view box and the size are put on the new SVG at once
  useLayoutEffect(() => {
    const svg = box.current?.querySelector('svg')
    if (!svg) return
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)
    svg.setAttribute('width', '100%')
    if (fit === 'box') svg.setAttribute('height', '100%')
    else svg.removeAttribute('height')
    svg.style.display = 'block'
    svg.style.width = '100%'
    svg.style.height = fit === 'box' ? '100%' : 'auto'
  }, [figure.svg, view, fit])

  useEffect(() => {
    const el = box.current
    if (!el || !interactive) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (!(r.width > 0 && r.height > 0)) return
      const fx = (e.clientX - r.left) / r.width
      const fy = (e.clientY - r.top) / r.height
      setView((v) => zoomView(v, { width: figure.width, height: figure.height }, fx, fy, e.deltaY < 0 ? 1.25 : 1 / 1.25))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [interactive, figure.width, figure.height])

  const onDown = (e: ReactMouseEvent) => {
    if (!interactive || e.button !== 0 || !zoomed) return
    const r = box.current?.getBoundingClientRect()
    if (!r || !(r.width > 0)) return
    const from = view
    const perPx = view.w / r.width
    setDragging(true)
    startDrag(e, { onMove: (dx, dy) => setView(panView(from, frame, dx * perPx, dy * perPx)), onEnd: () => setDragging(false) })
  }

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      data-rna-figure={label}
      data-zoomed={zoomed ? 'yes' : 'no'}
      title={interactive ? 'Scroll to zoom, drag to move, double-click to show all' : undefined}
      style={{ background: '#ffffff', borderRadius: 3, overflow: 'hidden', height: fit === 'box' ? '100%' : undefined, cursor: interactive && zoomed ? (dragging ? 'grabbing' : 'grab') : 'default', userSelect: 'none', lineHeight: 0 }}
      onMouseDown={onDown}
      onDoubleClick={interactive ? () => setView(fullView(frame)) : undefined}
      dangerouslySetInnerHTML={{ __html: figure.svg }}
    />
  )
}
