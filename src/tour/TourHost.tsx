// Mounted once in the Workspace: shows the tour layer, starts the welcome tour by itself at the first start of the app (once per profile) and starts it
// again, with every tour forgotten, when the Help window asks ("Show tours again").
import { useEffect } from 'react'
import TourOverlay from './TourOverlay'
import { WELCOME_TOUR, WELCOME_TOUR_ID } from './tourDefs'
import { endTour, findAnchor, startTour } from './tourController'
import { hasSeen, resetSeen } from './tourStore'
import { TOUR_RESTART_EVENT, toursEnabled } from './toursEnabled'

const POLL_MS = 200
const GIVE_UP_AFTER = 20 // 4 s

export default function TourHost() {
  useEffect(() => {
    if (!toursEnabled()) return
    let timer = 0
    let tries = 0
    // the top bar is there first, the start screen a moment later: the tour waits for the bar, then a short while more for the rest
    const attempt = () => {
      if (findAnchor(document, 'welcome-modules')) {
        timer = window.setTimeout(() => {
          if (!hasSeen(WELCOME_TOUR_ID)) startTour(WELCOME_TOUR, document)
        }, 600)
        return
      }
      if (++tries < GIVE_UP_AFTER) timer = window.setTimeout(attempt, POLL_MS)
    }
    if (!hasSeen(WELCOME_TOUR_ID)) attempt()
    const restart = () => {
      endTour()
      resetSeen()
      window.setTimeout(() => startTour(WELCOME_TOUR, document), 300)
    }
    window.addEventListener(TOUR_RESTART_EVENT, restart)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(TOUR_RESTART_EVENT, restart)
    }
  }, [])
  return <TourOverlay />
}
