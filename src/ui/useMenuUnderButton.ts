// Where a menu that stands on the page body is put (a window or a result list may clip what overflows it, so a menu is not drawn inside it): under its button, over it where
// the page ends below the menu, and kept on screen at the sides. One definition for every such menu (the oligo-lists button, the "Add to" button of a result row; a project rule).
import { useLayoutEffect, useState, type RefObject } from 'react'

export interface MenuPlace {
  top: number
  left: number
}

/** The place of a menu `w` wide and `h` high (`h` 0 while it is not measured yet) for a button at `b`, in a window `viewW` by `viewH`: under the button, over it only where the menu does not fit under it and does fit over it, kept on screen at the sides. Pure. */
export function menuPlace(b: { left: number; top: number; bottom: number }, w: number, h: number, viewW: number, viewH: number): MenuPlace {
  const below = b.bottom + 4
  const above = b.top - 4 - h
  return { top: h && below + h > viewH - 8 && above >= 8 ? above : below, left: Math.max(8, Math.min(b.left, viewW - w - 8)) }
}

/**
 * The place of the menu `panel` that opens under `button`, null until it is measured. Measured when it opens and again while it is open (the window may be moved, resized or scrolled);
 * the menu is first drawn off screen at `fallbackWidth` wide, so that its real width and height are known for the second measure.
 */
export function useMenuUnderButton(button: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, open: boolean, fallbackWidth = 420): MenuPlace | null {
  const [at, setAt] = useState<MenuPlace | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const b = button.current?.getBoundingClientRect()
      if (!b) return
      const next = menuPlace(b, panel.current?.offsetWidth ?? fallbackWidth, panel.current?.offsetHeight ?? 0, window.innerWidth, window.innerHeight)
      setAt((prev) => (prev && prev.top === next.top && prev.left === next.left ? prev : next))
    }
    place()
    window.addEventListener('resize', place)
    const t = window.setInterval(place, 300)
    return () => {
      window.removeEventListener('resize', place)
      window.clearInterval(t)
    }
  }, [open, button, panel, fallbackWidth])
  return at
}
