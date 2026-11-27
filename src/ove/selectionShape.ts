// What counts as a SELECTION, as one expression, in a module that reaches nothing.
//
// `selectors.ts` imports OVE's store, whose module graph drags `@teselagen/ui/ui.css` in, and the
// node test environment cannot parse CSS - the same trap that forced the maps to be `React.lazy`.
// So the predicate lives here, where it can be asserted on, and `selectors.ts` uses it for both
// answers it gives: `getSelectionRange` (read once) and `sliceHasSelectionRange` (subscribed to).
//
// Why it is a predicate at all: issue #128. The top bar computed the answer during render while
// Workspace subscribes to the undo history alone, so a selection - which touches neither `past` nor
// `future` - re-rendered nothing and every range-gated module stayed grey. A subscription needs a
// primitive to bail out on, and `getSelectionRange`'s object would be a new reference every time.

/** OVE's selection layer: a range, or -1/-1 for "there is none". */
export interface SelectionLayer {
  start: number
  end: number
}

/**
 * True when this layer names a real RANGE.
 *
 * `start > end` is valid and must stay valid: that is an origin-spanning selection on a circular
 * construct, not an empty one. A bare caret is not a selection - OVE holds
 * `caretPosition` and `selectionLayer` exclusively, and expresses "no range" with a negative bound.
 */
export function hasSelectionRange(sl: SelectionLayer | undefined): boolean {
  return !!sl && sl.start >= 0 && sl.end >= 0
}
