// What the Custom cloning window shows while the plan it asked for is not there yet (whole-app review stage 2, package 5; choice "C" of 25.11.2026 from
// three pictures): the plan from before stays, dimmed, and a muted line "Planning ..." stands above it.
//
// The planners answer within a few milliseconds for the plans a window usually holds (measured 25.11.2026 with the job the window builds: 3 to 8 parts, 1 to 5 ms in
// the planner itself); only a few cases take a noticeable time (ten AT-rich parts with the Gibson method: 1.9 s, ten AT-rich parts with Type IIS before the planners
// were made faster: 10 s). Shown at once, the line would appear and vanish within a frame or two at every rename, move or choice and push the plan down and up by a
// line each time. So the line and the dimming come only when the plan is still not there after PLANNING_SHOWN_AFTER_MS.
import { useEffect, useState } from 'react'

export const PLANNING_NOTE_TEXT = 'Planning ...'

/** The opacity of the plan from before while a newer one is on its way (variant C of the pictures chosen from). */
export const OLD_PLAN_OPACITY = 0.45

/** Well above what the plans of a window usually take, well below what a person takes to notice that something is slow. */
export const PLANNING_SHOWN_AFTER_MS = 150

/** True once `on` has been true for `ms` without a break; false at once when `on` is false (a new wait starts the count again). */
export function useShownAfterDelay(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) {
      setShown(false)
      return
    }
    const timer = setTimeout(() => setShown(true), ms)
    return () => clearTimeout(timer)
  }, [on, ms])
  return on && shown
}
