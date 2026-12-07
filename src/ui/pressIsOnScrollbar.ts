// A press on the scrollbar of an element is a mousedown on that element itself. A handler that means "a click on the empty background" (deselect the
// block, close the menu) therefore also runs when the user only takes hold of the scrollbar, and where that handler changes the layout the scrollbar
// moves away from under the pointer before it can be dragged (issue of 07.12.2026, the Designer: a selected block shrinks the strip of blocks, pressing
// its horizontal scrollbar deselected the block, the strip grew by 680 px and its scrollbar stood at the bottom edge of the window).
// The one test for it: the press hit the element itself, beyond the area its content fills.

/** The parts of a mouse event the test reads (`React.MouseEvent` fits). `offsetX` and `offsetY` are measured from the padding edge of the target. */
export interface ScrollbarPressEvent {
  target: unknown
  currentTarget: unknown
  nativeEvent: { offsetX: number; offsetY: number }
}

/** Whether the press is on a scrollbar of `el` (the element the handler is on), not on its content and not on its background. */
export function pressIsOnScrollbar(e: ScrollbarPressEvent, el: { clientWidth: number; clientHeight: number }): boolean {
  if (e.target !== e.currentTarget) return false
  const { offsetX, offsetY } = e.nativeEvent
  return offsetX >= el.clientWidth || offsetY >= el.clientHeight
}
