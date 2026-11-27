// BL-10 ref 4 — the annotation-track switches, our replacement for OVE's native View menu (OVE's
// whole menu bar is hidden via showMenuBar={false}).
//
// Until 2026-11-19 this file was the "View" dropdown of the top bar. It is now the LIST alone,
// shown as one section of the display options behind the gear (workspace/DisplayOptions.tsx;
// View, Translation and the font size had not earned their place in the bar).
//
// OVE stores per-annotation visibility as booleans in the editor slice under
// `annotationVisibility` (empirically inspected live: features / primers /
// cutsites / orfs / axis / axisNumbers / dnaColors / parts / translations …).
// We toggle them the same robust way the rest of the app drives OVE — read the
// slice, spread it, write the one changed key back through `updateEditor` — with
// NO dependency on OVE's internal menu-command system (which is why we can drop
// the native menu bar cleanly).
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { getSlice } from '../ove/selectors'
import { readFilter } from '../enzymes/enzymeFilterController'
import { useOveSelector } from '../ove/useOveSelector'
import { useEditorName } from './editorNameContext'
import { VIEW_TOGGLES, trackSignature } from './viewTracks'

/** The annotation tracks of the surrounding window's editor, one checkbox each. */
export default function ViewToggles() {
  // Multi-window: act on the surrounding window's editor (the top bar wraps the display options
  // in the focused document's EditorNameContext); defaults to EDITOR_NAME.
  const editorName = useEditorName()
  // Live tick state straight from the slice, as a STRING: the visibility object itself cannot be
  // subscribed to, OVE changes it in place (viewTracks.ts trackSignature).
  const shown = useOveSelector((root) => trackSignature(root.VectorEditor?.[editorName]?.annotationVisibility))
  const noEnzymes = useOveSelector(() => readFilter(store, editorName).length === 0)

  const toggle = (key: string) => {
    const current: Record<string, unknown> = getSlice(editorName).annotationVisibility ?? {}
    updateEditor(store, editorName, {
      annotationVisibility: { ...current, [key]: !current[key] },
    })
  }

  return (
    <div className="app-display-options__tracks">
      {VIEW_TOGGLES.map(({ label, key }, i) => (
        <label key={key} className="app-view-menu__item">
          <input type="checkbox" checked={shown[i] === '1'} onChange={() => toggle(key)} />
          {label}
          {/* "Cut sites ✓" with not one site on the map: the set of enzymes starts EMPTY by
              decision, and nothing said so (UX review 09.10.2026, S2-06). The tick stays true,
              the row says what is missing and where it is chosen. */}
          {key === 'cutsites' && noEnzymes && <span className="app-view-menu__hint">no enzymes selected</span>}
        </label>
      ))}
    </div>
  )
}
