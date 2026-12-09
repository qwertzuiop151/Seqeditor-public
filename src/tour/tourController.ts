// The one tour that is running (a tour is modal, so there is never more than one): started by the welcome host or by a module window at its first opening,
// shown by TourOverlay. A start marks the tour as seen at once (tourStore.ts).
import { availableSteps } from './tourFlow'
import { markSeen } from './tourStore'
import type { TourDef, TourStep } from './tourTypes'

export interface ActiveTour {
  def: TourDef
  /** Where the anchors are looked for: the module's window, or the whole page for the welcome tour. */
  scope: ParentNode
  /** The steps whose element was on screen when the tour started. */
  steps: TourStep[]
}

let active: ActiveTour | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const getActiveTour = (): ActiveTour | null => active

export function subscribeTour(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The element a step points at: the first one with its `data-tour` value inside the scope that has a box (is drawn). */
export function findAnchor(scope: ParentNode, anchor: string): HTMLElement | null {
  const found = scope.querySelectorAll<HTMLElement>('[data-tour="' + anchor + '"]')
  for (const el of Array.from(found)) if (el.getClientRects().length > 0) return el
  return null
}

/**
 * The box the layer lies over for an element: its own, or, for an element marked `data-tour-fit="children"` (a bar that is wider than what it holds), the box
 * that its drawn children span together.
 */
export function anchorBox(el: HTMLElement): { x: number; y: number; w: number; h: number } {
  if (el.getAttribute('data-tour-fit') === 'children') {
    const rects = Array.from(el.children)
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
    if (rects.length > 0) {
      const x1 = Math.min(...rects.map((r) => r.left))
      const y1 = Math.min(...rects.map((r) => r.top))
      const x2 = Math.max(...rects.map((r) => r.right))
      const y2 = Math.max(...rects.map((r) => r.bottom))
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
    }
  }
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/** Starts a tour unless another one runs or none of its steps has an element on screen. Returns whether it started. */
export function startTour(def: TourDef, scope: ParentNode): boolean {
  if (active) return false
  const steps = availableSteps(def.steps, (a) => findAnchor(scope, a) !== null)
  if (steps.length === 0) return false
  markSeen(def.id)
  active = { def, scope, steps }
  emit()
  return true
}

export function endTour(): void {
  if (!active) return
  active = null
  emit()
}
