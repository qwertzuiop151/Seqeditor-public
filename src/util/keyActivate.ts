// What the keyboard does to a clickable that is no <button> (a table row, a header cell or a chevron that carries role="button" and tabIndex): Enter and Space do what a click does.
// The one definition of that handler; the guard src/a11yClickables.test.ts asks every such element for role + onKeyDown, and `onKeyDown={keyActivate(...)}` is both.
import type { KeyboardEvent } from 'react'

/**
 * `onKeyDown` of an element that answers a click: Enter and Space run `activate` (and Space does not scroll the list instead), every other key is left alone.
 * `stopPropagation`: the element sits inside another one that answers the same keys (a count pill or a chevron inside a result row), so the key must not reach the outer one too.
 */
export const keyActivate =
  (activate: () => void, opts: { stopPropagation?: boolean } = {}) =>
  (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (opts.stopPropagation) e.stopPropagation()
      activate()
    }
  }
