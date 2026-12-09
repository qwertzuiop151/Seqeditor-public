// The tour layer (variant A of 08.12.2026): the page is dimmed except for the element the step points at, and a card beside it says what the element does.
// One step at a time; Next (the one blue button, a project rule) goes on and reads Done at the last step; Skip tour, Esc and Done end the tour. Enter and the
// right arrow go on. The layer follows its element every frame (a window moves, a table grows when its rows arrive) and leaves a step whose element is gone.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { createPortal } from 'react-dom'
import './tour.css'
import { anchorBox, endTour, findAnchor, getActiveTour, subscribeTour, type ActiveTour } from './tourController'
import { offersSkip, primaryLabel, stepCounter } from './tourFlow'
import { holePath, placeCard, type Box, type CardPlacement } from './placeCard'
import type { TourStep } from './tourTypes'

const CARD_WIDTH = 380
const PAD = 6

/** The layer hangs on the page body, outside the app's dark theme: `bp3-dark` gives its buttons the app's normal dark button look, not Blueprint's light one. */
export const TOUR_LAYER_CLASS = 'app-tour bp3-dark'

/** The card itself: no state, no layout (drawn once in a static render by the test of its wording). */
export function TourCard({
  step,
  index,
  total,
  placement,
  onNext,
  onSkip,
  cardRef,
}: {
  step: TourStep
  index: number
  total: number
  placement: CardPlacement
  onNext: () => void
  onSkip: () => void
  cardRef?: Ref<HTMLDivElement>
}) {
  return (
    <div className="app-tour__card" ref={cardRef} style={{ left: Math.round(placement.left), top: Math.round(placement.top), width: CARD_WIDTH }}>
      {(placement.side === 'below' || placement.side === 'above') && (
        <span className={`app-tour__arrow app-tour__arrow--${placement.side}`} style={{ left: Math.round(placement.arrowX) - 7 }} />
      )}
      <div className="app-tour__head">
        <strong>{step.title}</strong>
        <span className="app-tour__count">{stepCounter(index, total)}</span>
      </div>
      <p className="app-tour__text">{step.text}</p>
      <div className="app-tour__foot">
        <span className="app-tour__dots" aria-hidden="true">
          {Array.from({ length: total }, (_, k) => (
            <span key={k} className={k === index ? 'app-tour__dot app-tour__dot--now' : 'app-tour__dot'} />
          ))}
        </span>
        <span className="app-tour__buttons">
          {offersSkip(index, total) && (
            <button type="button" className="bp3-button bp3-small" onClick={onSkip}>
              Skip tour
            </button>
          )}
          <button type="button" className="bp3-button bp3-small bp3-intent-primary" autoFocus onClick={onNext}>
            {primaryLabel(index, total)}
          </button>
        </span>
      </div>
    </div>
  )
}

function sameBox(a: Box | null, b: Box): boolean {
  return !!a && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5
}

function TourRun({ tour }: { tour: ActiveTour }) {
  const { steps, scope } = tour
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight })
  const [cardSize, setCardSize] = useState({ w: CARD_WIDTH, h: 150 })
  const cardRef = useRef<HTMLDivElement>(null)
  const step = steps[Math.min(index, steps.length - 1)]

  const next = () => {
    if (index >= steps.length - 1) endTour()
    else setIndex(index + 1)
  }

  // the element of the step, followed every frame; a step whose element stays away is left (a window closed, a panel folded)
  useEffect(() => {
    let frame = 0
    let missing = 0
    const tick = () => {
      if (scope instanceof Element && !scope.isConnected) {
        endTour()
        return
      }
      const el = findAnchor(scope, step.anchor)
      if (el) {
        missing = 0
        const b = anchorBox(el)
        setBox((prev) => (sameBox(prev, b) ? prev : b))
      } else if (++missing > 40) {
        if (index >= steps.length - 1) endTour()
        else setIndex(index + 1)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [scope, step.anchor, index, steps.length])

  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // the card's own size, for placing it (the words decide its height)
  useLayoutEffect(() => {
    const c = cardRef.current
    if (c && (c.offsetWidth !== cardSize.w || c.offsetHeight !== cardSize.h)) setCardSize({ w: c.offsetWidth, h: c.offsetHeight })
  })

  // keys: Esc ends, Enter and the right arrow go on, Tab stays between the card's buttons (the page behind is out of reach)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        endTour()
      } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault()
        e.stopPropagation()
        next()
      } else if (e.key === 'Tab') {
        const buttons = Array.from(cardRef.current?.querySelectorAll('button') ?? [])
        if (buttons.length === 0) return
        e.preventDefault()
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // the focus the page had comes back when the tour ends
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    return () => before?.focus?.()
  }, [])

  // a press on the dimmed page is swallowed (the page behind is out of reach, and a menu behind must not take it for a click outside); the card's own
  // buttons are not touched, which is why this is a listener on the layer that looks at where the press began and not a handler on every element
  const layerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const swallow = (e: Event) => {
      if (e.target === layer) e.stopPropagation()
    }
    layer.addEventListener('mousedown', swallow)
    layer.addEventListener('click', swallow)
    return () => {
      layer.removeEventListener('mousedown', swallow)
      layer.removeEventListener('click', swallow)
    }
  }, [])

  const placement = box ? placeCard(box, cardSize, view) : null
  return (
    <div ref={layerRef} className={TOUR_LAYER_CLASS} role="dialog" aria-modal="true" aria-label="Tour">
      {box && placement && (
        <>
          <div className="app-tour__scrim" style={{ clipPath: 'path(evenodd, "' + holePath(view, box, PAD) + '")' }} />
          <div className="app-tour__hole" style={{ left: Math.round(box.x) - PAD, top: Math.round(box.y) - PAD, width: Math.round(box.w) + 2 * PAD, height: Math.round(box.h) + 2 * PAD }} />
          <TourCard step={step} index={index} total={steps.length} placement={placement} onNext={next} onSkip={endTour} cardRef={cardRef} />
        </>
      )}
    </div>
  )
}

export default function TourOverlay() {
  const tour = useSyncExternalStore(subscribeTour, getActiveTour)
  if (!tour) return null
  return createPortal(<TourRun key={tour.def.id} tour={tour} />, document.body)
}
