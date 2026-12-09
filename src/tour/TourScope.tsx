// Wraps the content of a module window (Workspace renders every tool window inside one; the Designer, the Enzymes panel and the Annotate primers dialog
// carry one of their own): at the FIRST opening of a module that has a tour, the tour starts by itself once the window is drawn (one of the elements of the
// tour is on screen and what is on screen has stopped changing, tourFlow.ts) and no other tour runs. The wrapper has no box of its own (`display: contents`),
// so it changes nothing in the layout of the window; it only gives the tour its scope, so that a second window of the same module is never mixed up with
// the first.
import { useEffect, useRef, type ReactNode } from 'react'
import { MODULE_TOURS } from './tourDefs'
import { findAnchor, getActiveTour, startTour } from './tourController'
import { readyToStart } from './tourFlow'
import { hasSeen } from './tourStore'
import { toursEnabled } from './toursEnabled'

const POLL_MS = 150
const GIVE_UP_AFTER_MS = 6000 // a window that is not drawn by then (or a tour that is still running) gets no tour at this opening

export default function TourScope({ toolId, children }: { toolId: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const def = MODULE_TOURS[toolId]
    if (!def || !toursEnabled() || hasSeen(def.id)) return
    const giveUpAfter = GIVE_UP_AFTER_MS + (def.waitFor?.upToMs ?? 0)
    const begun = performance.now()
    let firstAt: number | null = null
    let changedAt = begun
    let lastKey = ''
    let timer = 0
    const tick = () => {
      const scope = ref.current
      if (!scope) return
      const now = performance.now()
      const present = def.steps.filter((s) => findAnchor(scope, s.anchor)).map((s) => s.anchor)
      const key = present.join('|')
      if (key !== lastKey) {
        lastKey = key
        changedAt = now
      }
      if (present.length > 0 && firstAt === null) firstAt = now
      if (!getActiveTour() && firstAt !== null && readyToStart(def, present, now - changedAt, now - firstAt)) {
        if (!hasSeen(def.id)) startTour(def, scope)
        return
      }
      if (now - begun < giveUpAfter) timer = window.setTimeout(tick, POLL_MS)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [toolId])
  return (
    <div ref={ref} data-tour-scope={toolId} style={{ display: 'contents' }}>
      {children}
    </div>
  )
}
