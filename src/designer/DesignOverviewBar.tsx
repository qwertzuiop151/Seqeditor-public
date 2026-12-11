// The overview bar of the Designer: a scale model of the strip of blocks in one thin row above it. Every block stands on the bar where it stands in the strip, a FIXED frame marks what is in view and slides as
// the strip scrolls (his correction of 07.12.2026: not a frame that jumps from block to block), a mark under the selected block, the name of a block on its segment where there is room. A press on the bar puts
// the view over that spot, a press inside the frame takes hold of it where it is, and dragging moves the view along: the bar is the scrollbar of the strip with a picture of it. It never selects a block or
// marks text. designOverview.ts has the arithmetic. Where the strip is wrapped into rows there is no sideways scroll: the bar then shows the blocks by their shares and the frame holds the blocks in view.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { readableText } from '../util/color'
import { useDragGesture } from '../util/useDragGesture'
import { colorForIndex } from './designModel'
import {
  blockAtFraction,
  blocksInView,
  grabOffsetOf,
  overviewLabelFits,
  overviewNeeded,
  overviewWeight,
  scrollToCenter,
  slotsByShare,
  slotsOfBlocks,
  viewFrame,
  viewportFrame,
  type BarSlot,
} from './designOverview'
import type { DesignBox } from './designTypes'

const barStyle: CSSProperties = {
  margin: '10px 24px 8px',
  position: 'relative',
  height: 30,
  flex: '0 0 auto',
  userSelect: 'none',
  background: 'rgba(255,255,255,0.04)',
  borderRadius: 3,
}

interface Geometry {
  /** The place of each block on the bar (null where the block is not drawn). */
  slots: (BarSlot | null)[]
  /** The frame of the view (null where none is in view). */
  frame: BarSlot | null
  /** False when every block fits on one line without overflow (issue #247: bar is hidden). */
  visible: boolean
}

const EMPTY: Geometry = { slots: [], frame: null, visible: false }
const same = (a: BarSlot | null, b: BarSlot | null): boolean => (a === null || b === null ? a === b : Math.abs(a.left - b.left) < 1e-4 && Math.abs(a.width - b.width) < 1e-4)
const sameGeometry = (a: Geometry, b: Geometry): boolean => a.visible === b.visible && a.slots.length === b.slots.length && same(a.frame, b.frame) && a.slots.every((s, i) => same(s, b.slots[i]))

export default function DesignOverviewBar({
  boxes,
  selectedId,
  wrap,
  pxPerUnit,
  trackRef,
  boxRefs,
}: {
  boxes: DesignBox[]
  selectedId: string | null
  /** The strip is wrapped into rows (no sideways scroll). */
  wrap: boolean
  pxPerUnit: number
  /** The scrolling strip the bar is the map of. */
  trackRef: RefObject<HTMLDivElement | null>
  /** The elements of the blocks in the strip, by block id. */
  boxRefs: MutableRefObject<Map<string, HTMLDivElement>>
}) {
  const startDrag = useDragGesture()
  const barRef = useRef<HTMLDivElement>(null)
  const [geo, setGeo] = useState<Geometry>(EMPTY)
  const [barWidth, setBarWidth] = useState(0)
  const [dragging, setDragging] = useState(false)

  // Where the blocks and the view really are, read from the strip. Called after every render of the bar, on scrolling and when the strip or the bar changes size.
  const measure = (): Geometry => {
    const track = trackRef.current
    if (!track) return EMPTY
    const t = track.getBoundingClientRect()
    const rects = boxes.map((b) => boxRefs.current.get(b.id)?.getBoundingClientRect() ?? null)
    const visible = overviewNeeded({ wrap, clientWidth: track.clientWidth, scrollWidth: track.scrollWidth, clientHeight: track.clientHeight, scrollHeight: track.scrollHeight, rects })
    if (!visible) return EMPTY
    if (!wrap) {
      const sw = track.scrollWidth
      return { visible: true, slots: slotsOfBlocks(rects.map((r) => (r ? { left: r.left - t.left + track.scrollLeft, width: r.width } : null)), sw), frame: viewportFrame(track.scrollLeft, track.clientWidth, sw) }
    }
    const weights = boxes.map((b) => overviewWeight(b.length, pxPerUnit))
    const range = blocksInView(rects, { left: t.left, top: t.top, right: t.left + track.clientWidth, bottom: t.top + track.clientHeight })
    return { visible: true, slots: slotsByShare(weights), frame: viewFrame(weights, range) }
  }
  const measureRef = useRef(measure)
  measureRef.current = measure
  const update = () => {
    const next = measureRef.current()
    setGeo((was) => (sameGeometry(was, next) ? was : next))
  }
  useLayoutEffect(update)
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const bar = barRef.current
    const onSize = () => {
      if (barRef.current) setBarWidth(barRef.current.clientWidth)
      update()
    }
    onSize()
    track.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onSize)
    ro?.observe(track)
    if (bar) ro?.observe(bar)
    return () => {
      track.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [trackRef, wrap, geo.visible])

  const fractionAt = (clientX: number): number => {
    const r = barRef.current?.getBoundingClientRect()
    return r && r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0
  }

  // The view goes to the spot at `fraction` of the bar and centres on it. Sideways strip: the spot is the same share of the strip's scrollable width. Wrapped strip: the block under that spot, in the middle of the rows in view.
  const navigate = (fraction: number) => {
    const track = trackRef.current
    if (!track || !boxes.length) return
    const client = { width: track.clientWidth, height: track.clientHeight }
    const max = { left: track.scrollWidth - track.clientWidth, top: track.scrollHeight - track.clientHeight }
    if (!wrap) {
      track.scrollTo({ left: scrollToCenter({ x: fraction * track.scrollWidth, y: 0 }, client, max).left })
      return
    }
    const { index } = blockAtFraction(boxes.map((b) => overviewWeight(b.length, pxPerUnit)), fraction)
    const el = boxRefs.current.get(boxes[index].id)
    if (!el) return
    const t = track.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    track.scrollTo({ top: scrollToCenter({ x: 0, y: r.top - t.top + track.scrollTop + r.height / 2 }, client, max).top })
  }

  const onMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const f0 = fractionAt(e.clientX)
    // inside the frame: take hold of it where it is (no jump); outside: put the view over that spot
    const grab = wrap ? null : grabOffsetOf(geo.frame, f0)
    if (grab === null) navigate(f0)
    setDragging(true)
    startDrag(e, { onMove: (_dx, _dy, ev) => navigate(fractionAt(ev.clientX) - (grab ?? 0)), onEnd: () => setDragging(false) })
  }

  if (!geo.visible) return null

  return (
    <div ref={barRef} data-design-overview role="group" aria-label="Overview of all blocks" style={{ ...barStyle, cursor: dragging ? 'grabbing' : 'grab' }} onMouseDown={onMouseDown}>
      {boxes.map((box, i) => {
        const slot = geo.slots[i]
        if (!slot) return null
        const fill = box.color ?? colorForIndex(i)
        return (
          <div
            key={box.id}
            data-overview-block={box.id}
            title={`${box.name || 'Block'}${box.type ? ` (${box.type})` : ''}`}
            style={{ position: 'absolute', top: 0, bottom: 0, left: `${slot.left * 100}%`, width: `${slot.width * 100}%`, background: fill, boxSizing: 'border-box', borderLeft: '1px solid #12151a', userSelect: 'none' }}
          >
            {overviewLabelFits(slot.width * barWidth) && (
              <span
                data-overview-label
                style={{ display: 'block', padding: '0 5px', lineHeight: '30px', font: '600 11px system-ui, sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: readableText(fill), pointerEvents: 'none' }}
              >
                {box.name}
              </span>
            )}
            {box.id === selectedId && <span data-overview-selected style={{ position: 'absolute', left: 0, right: 0, bottom: -7, height: 3, background: '#fff', borderRadius: 1 }} />}
          </div>
        )
      })}
      {geo.frame && (
        <div
          data-overview-frame
          style={{
            position: 'absolute',
            top: -3,
            bottom: -3,
            left: `${geo.frame.left * 100}%`,
            width: `${geo.frame.width * 100}%`,
            border: '2px solid #fff',
            borderRadius: 3,
            background: 'rgba(255,255,255,0.10)',
            boxShadow: '0 0 0 1px rgba(0,0,0,0.5)',
            pointerEvents: 'none',
            boxSizing: 'border-box',
          }}
        />
      )}
    </div>
  )
}
