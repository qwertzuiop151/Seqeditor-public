// A project rule — SHARED annotation interaction for the custom maps. Both maps built the
// same hover-state object and the same click-to-select, but had DRIFTED: the circular map
// called e.stopPropagation() on the annotation click while the linear map did not. This is
// the one place that defines both, so click/hover semantics can't diverge between views.
import type React from 'react'
import type { MapAnnotation } from './annotations'
import type { HoverState } from './FeatureTooltip'
import { setMapSelection } from './selection'
import { tryPickFromAnnotation } from './primerPickMode'

// A SELECTION DRAG THAT ENDS ON AN ANNOTATION IS FOLLOWED BY A CLICK ON IT. Press and release land on
// the same shape, so the browser sends a click after the release, and the click handler below selected
// the WHOLE annotation: the dragged range 100..300 inside a feature 51..500 became 51..500 the moment
// the button came up (whole-app review 22.11.2026, both maps). The map that ran the drag says so here
// when the button comes up after a drag that moved; the click that follows in the same turn of the
// event loop is then swallowed. The mark clears itself right after, so a release that is NOT followed
// by a click (the pointer left the shape) cannot swallow the next real click.
let dragJustEnded = false
export function selectionDragEnded(): void {
  dragJustEnded = true
  setTimeout(() => {
    dragJustEnded = false
  }, 0)
}

/**
 * Mouse handlers for a single annotation shape, shared by Circular + Linear maps:
 *  - onMouseMove  → publish the cursor-anchored hover ({ ann, clientX, clientY }).
 *  - onMouseLeave → clear the hover (FB-33). Without this the tooltip only cleared when
 *                   the pointer left the WHOLE map container, so moving off an element onto
 *                   the map background (visible in the circular view, one big SVG) left the
 *                   tooltip stuck. Defined here so both maps hide it identically.
 *  - onClick      → select the annotation's range in OVE. stopPropagation so the click
 *                   never also reaches a map-background handler (the behaviour the circular
 *                   map already had; the linear map now matches it).
 */
export function annotationMouseProps(
  ann: MapAnnotation,
  editorName: string,
  setHover: (h: HoverState | null) => void,
): {
  onMouseMove: (e: React.MouseEvent) => void
  onMouseLeave: () => void
  onClick: (e: React.MouseEvent) => void
} {
  return {
    onMouseMove: (e) => setHover({ ann, clientX: e.clientX, clientY: e.clientY }),
    onMouseLeave: () => setHover(null),
    onClick: (e) => {
      e.stopPropagation()
      // The click that ends a selection drag is not a click on the annotation.
      if (dragJustEnded) return
      // "Pick from map" mode: a primer click resolves the pick instead of selecting its range.
      if (tryPickFromAnnotation(ann, editorName)) return
      setMapSelection(ann.start, ann.end, editorName)
    },
  }
}
