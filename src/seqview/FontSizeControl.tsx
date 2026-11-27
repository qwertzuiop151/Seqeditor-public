// BL-20 — adjustable sequence base font size (OVE row-view charWidth).
//
// Shows the current width with -/+ steppers. Writing goes through OVE's own
// updateSequenceSpacing action (setCharWidth), which updates the live row view
// AND persists to localStorage "charWidth" so the choice survives reloads.
import { useEditorSlice } from './useEditorSlice'
import { useEditorName } from '../editor/editorNameContext'
import { setCharWidth } from './oveTranslation'
import {
  CHAR_WIDTH_STEP,
  MAX_CHAR_WIDTH,
  MIN_CHAR_WIDTH,
  clampCharWidth,
  effectiveCharWidth,
} from './fontSize'

export default function FontSizeControl() {
  // Multi-window: size the focused document's row view (shared top bar wraps this in
  // the focused doc's EditorNameContext); defaults to EDITOR_NAME.
  const editorName = useEditorName()
  const { charWidth } = useEditorSlice()
  const width = clampCharWidth(charWidth ?? effectiveCharWidth())

  return (
    <div className="sv-font" title="Sequence font size">
      <span className="sv-font__glyph" aria-hidden>
        A
      </span>
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-small"
        aria-label="Decrease sequence font size"
        disabled={width <= MIN_CHAR_WIDTH}
        onClick={() => setCharWidth(width - CHAR_WIDTH_STEP, editorName)}
      >
        &minus;
      </button>
      <span className="sv-font__value">{width}</span>
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-small"
        aria-label="Increase sequence font size"
        disabled={width >= MAX_CHAR_WIDTH}
        onClick={() => setCharWidth(width + CHAR_WIDTH_STEP, editorName)}
      >
        +
      </button>
    </div>
  )
}
