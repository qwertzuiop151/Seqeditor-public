// The part of a figure of the RNA folding window that is shown: the whole figure, or a magnified part of it (the mouse wheel zooms, a drag moves). Pure arithmetic on the view box of the SVG, so the rules are tested without a window
// (RnaFigure.tsx is the component that applies it). The view keeps the aspect ratio of the figure and never leaves it.

export interface ViewBox {
  x: number
  y: number
  w: number
  h: number
}

export interface FrameSize {
  width: number
  height: number
}

/** The most the figure is magnified: the visible part is at least this many times narrower than the figure. */
export const MAX_ZOOM = 40

export const fullView = (frame: FrameSize): ViewBox => ({ x: 0, y: 0, w: frame.width, h: frame.height })

export const isZoomed = (view: ViewBox, frame: FrameSize): boolean => view.w < frame.width - 1e-6

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The view moved so that it lies inside the frame. */
export function keepInside(view: ViewBox, frame: FrameSize): ViewBox {
  return { ...view, x: within(view.x, 0, Math.max(0, frame.width - view.w)), y: within(view.y, 0, Math.max(0, frame.height - view.h)) }
}

/**
 * The view after zooming by `factor` (above 1 magnifies) with the point under the pointer staying where it is: `fx` and `fy` are the pointer's place in the visible part, 0 to 1. The visible part never grows
 * beyond the frame and never shrinks below 1/MAX_ZOOM of it.
 */
export function zoomView(view: ViewBox, frame: FrameSize, fx: number, fy: number, factor: number): ViewBox {
  if (!(factor > 0) || !Number.isFinite(factor)) return view
  const w = within(view.w / factor, frame.width / MAX_ZOOM, frame.width)
  const h = (w * frame.height) / frame.width
  const px = view.x + within(fx, 0, 1) * view.w
  const py = view.y + within(fy, 0, 1) * view.h
  return keepInside({ x: px - within(fx, 0, 1) * w, y: py - within(fy, 0, 1) * h, w, h }, frame)
}

/** The view after the pointer travelled (`dx`, `dy`) figure units since the press: the figure follows the pointer. */
export function panView(start: ViewBox, frame: FrameSize, dx: number, dy: number): ViewBox {
  return keepInside({ ...start, x: start.x - dx, y: start.y - dy }, frame)
}
