// BL-17 — translation / reading-frame controls.
//
// The switches for OVE's native 6-frame translation:
//   - each of the 6 frames individually (1-3 = top/forward, 4-6 = bottom/reverse)
//   - "All top" (1-3) and "All bottom" (4-6) group shortcuts
//   - a separate "ORFs only" option (real proteins, not whole-sequence frames)
//   - "Clear all" -> back to the default of NO translations
//
// Frame toggles show the WHOLE-SEQUENCE translation in that frame (OVE default);
// ORFs-only is the separate ORF track. State is read from OVE's slice so the
// checkboxes always reflect reality (incl. reset on load).
//
// Until 2026-11-19 this file was the "Translation" dropdown of the top bar (a <details> with its
// own popover). It is now the PANEL alone, one section of the display options behind the gear
// (workspace/DisplayOptions.tsx), which owns opening and closing.
import { useEditorSlice } from './useEditorSlice'
import { useEditorName } from '../editor/editorNameContext'
import {
  setFrameTranslation,
  setFramesBulk,
  setOrfOnly,
  resetTranslationsToDefault,
} from './oveTranslation'
import {
  BOTTOM_FRAMES,
  TOP_FRAMES,
  allFramesActive,
  oveKeyToUserFrame,
  type FrameState,
  type OveFrameKey,
} from './translationFrames'

function FrameRow({
  frames,
  keys,
  editorName,
}: {
  frames: FrameState
  keys: readonly OveFrameKey[]
  editorName: string
}) {
  return (
    <div className="sv-tr__frames">
      {keys.map((key) => (
        <label key={key} className="sv-tr__frame">
          <input
            type="checkbox"
            checked={frames[key] === true}
            onChange={(e) => setFrameTranslation(key, e.target.checked, editorName)}
          />
          <span>Frame {oveKeyToUserFrame(key)}</span>
        </label>
      ))}
    </div>
  )
}

/** The translation switches of the surrounding window's editor. */
export default function TranslationPanel() {
  // Multi-window: drive the focused document's editor (the top bar wraps the display options in
  // the focused doc's EditorNameContext); defaults to EDITOR_NAME.
  const editorName = useEditorName()
  const slice = useEditorSlice()
  const frames: FrameState = slice.frameTranslations ?? {}
  const vis = slice.annotationVisibility ?? {}

  const topAll = allFramesActive(frames, TOP_FRAMES)
  const bottomAll = allFramesActive(frames, BOTTOM_FRAMES)
  const orfOnly = vis.orfs === true && vis.orfTranslations === true

  return (
    <div className="sv-tr__body">
      <div className="sv-tr__group">
        <label className="sv-tr__grouptoggle">
          <input
            type="checkbox"
            checked={topAll}
            onChange={(e) => setFramesBulk(TOP_FRAMES, e.target.checked, editorName)}
          />
          <strong>All top frames (1-3)</strong>
        </label>
        <FrameRow frames={frames} keys={TOP_FRAMES} editorName={editorName} />
      </div>

      <div className="sv-tr__group">
        <label className="sv-tr__grouptoggle">
          <input
            type="checkbox"
            checked={bottomAll}
            onChange={(e) => setFramesBulk(BOTTOM_FRAMES, e.target.checked, editorName)}
          />
          <strong>All bottom frames (4-6)</strong>
        </label>
        <FrameRow frames={frames} keys={BOTTOM_FRAMES} editorName={editorName} />
      </div>

      <label className="sv-tr__orf">
        <input
          type="checkbox"
          checked={orfOnly}
          onChange={(e) => setOrfOnly(e.target.checked, editorName)}
        />
        <span>ORFs only</span>
      </label>

      <button
        type="button"
        className="bp3-button bp3-small sv-tr__clear"
        onClick={() => resetTranslationsToDefault(editorName)}
      >
        Clear all translations
      </button>
    </div>
  )
}
