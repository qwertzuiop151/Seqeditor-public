// The line from the field of the seam the ring shows to the field in front of the same junction in the plan (the junction after the part that shownJunction.ts names). It is drawn over the two columns of the Custom cloning
// window, measured from the two fields as the page lays them out (`data-junction-ring-pill` on the ring, `data-junction-plan-pill` in the plan) and measured again whenever either side moves: a scroll of the plan, a new
// plan, a resize. The way it runs is `junctionConnectorRoute.ts`. It is not drawn while the field in the plan is scrolled out of the plan's column. It takes no pointer events.
import { useEffect, useState, type RefObject } from 'react'
import { connectorPoints, type Box, type Point } from './junctionConnectorRoute'
import { useShownJunction } from './shownJunction'

interface Line {
  width: number
  height: number
  points: Point[]
}

const sameLine = (a: Line | null, b: Line | null) => a === b || (!!a && !!b && a.width === b.width && a.height === b.height && JSON.stringify(a.points) === JSON.stringify(b.points))

export default function JunctionConnector({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const shown = useShownJunction()
  const [line, setLine] = useState<Line | null>(null)
  useEffect(() => {
    const root = rootRef.current
    if (shown === null || !root) {
      setLine(null)
      return
    }
    let frame = 0
    const set = (next: Line | null) => setLine((prev) => (sameLine(prev, next) ? prev : next))
    const measure = () => {
      frame = 0
      const rb = root.getBoundingClientRect()
      if (rb.width === 0 || rb.height === 0) return set(null) // the window is not on screen
      const field = root.querySelector(`[data-junction-ring-pill="${shown}"]`)
      const target = root.querySelector(`[data-junction-plan-pill="${shown}"]`)
      const ring = root.querySelector('svg[aria-label^="Parts of the circle"]')
      const leftColumn = root.querySelector('[data-parts-column]')
      const planColumn = root.querySelector('[data-plan-column]')
      if (!field || !target || !ring || !leftColumn || !planColumn) return set(null)
      const fr = field.getBoundingClientRect()
      const tr = target.getBoundingClientRect()
      const gr = ring.getBoundingClientRect()
      const lr = leftColumn.getBoundingClientRect()
      const pr = planColumn.getBoundingClientRect()
      const ty = (tr.top + tr.bottom) / 2
      if (ty < pr.top + 4 || ty > pr.bottom - 4) return set(null)
      const rel = (b: DOMRect): Box => ({ left: b.left - rb.left, top: b.top - rb.top, right: b.right - rb.left, bottom: b.bottom - rb.top })
      set({
        width: rb.width,
        height: rb.height,
        points: connectorPoints({
          field: rel(fr),
          ringCentre: { x: gr.left - rb.left + gr.width / 2, y: gr.top - rb.top + gr.height / 2 },
          target: rel(tr),
          gutterX: (lr.right + pr.left) / 2 - rb.left,
          laneTop: gr.top - rb.top + 8,
          laneBottom: gr.bottom - rb.top - 8,
        }),
      })
    }
    measure()
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    window.addEventListener('resize', schedule)
    root.addEventListener('scroll', schedule, true)
    const mutations = new MutationObserver(schedule)
    mutations.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['x', 'y', 'width', 'height', 'transform', 'style'] })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    resize?.observe(root)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      root.removeEventListener('scroll', schedule, true)
      mutations.disconnect()
      resize?.disconnect()
    }
  }, [shown, rootRef])
  if (!line) return null
  const first = line.points[0]
  const last = line.points[line.points.length - 1]
  return (
    <svg aria-hidden data-junction-connector="" width={line.width} height={line.height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 5 }}>
      <polyline points={line.points.map((p) => p.join(',')).join(' ')} fill="none" stroke="#ffffff" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={first[0]} cy={first[1]} r={3.6} fill="#ffffff" />
      <circle cx={last[0]} cy={last[1]} r={3.6} fill="#ffffff" />
    </svg>
  )
}
