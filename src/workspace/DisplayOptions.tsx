// The display options of the sequence view, behind ONE gear at the right of the top bar: which
// annotation tracks are drawn, the reading-frame translations, the size of the sequence letters.
//
// 19.11.2026, on a bar that carried View, Translation and Font size as three controls of
// their own: they fit into one small thing of their own, a gear on the right,
// where the options are chosen; they had not earned their place in the bar. They are
// settings that are changed now and then, not tools that are started, so they cost the bar one
// button instead of three.
//
// The three sections are the SAME parts the three controls were made of (ViewToggles,
// TranslationPanel, FontSizeControl); this file only owns the button and the opening and closing.
// They act on the window in front: the top bar wraps this in that window's EditorNameContext.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useOutsideClose } from './useOutsideClose'
import { OPEN_DISPLAY_OPTIONS_EVENT } from './topBarEvents'
import ViewToggles from '../editor/ViewMenu'
import TranslationPanel from '../seqview/TranslationControls'
import FontSizeControl from '../seqview/FontSizeControl'
import {
  DEFAULT_UI_SCALE,
  MAX_UI_SCALE,
  MIN_UI_SCALE,
  UI_SCALE_STEP,
  formatUiScale,
  getUiScale,
  setUiScale,
  stepUiScale,
  subscribeUiScale,
} from '../ui/uiScale'

export default function DisplayOptions({
  enabled,
  reason,
}: {
  /** A sequence window is in front; the sequence-specific sections act on its view. */
  enabled: boolean
  /** Why sequence-specific options are unavailable when no sequence window is in front. */
  reason: string | null
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const uiScale = useSyncExternalStore(subscribeUiScale, getUiScale, getUiScale)
  useOutsideClose(root, open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  // N6: the Tools menu row "Display options" opens this panel (the row raised the construct first).
  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener(OPEN_DISPLAY_OPTIONS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_DISPLAY_OPTIONS_EVENT, onOpen)
  }, [])

  const what = 'Settings: interface scale, annotation tracks, translation, font size'
  const atMin = uiScale <= MIN_UI_SCALE
  const atMax = uiScale >= MAX_UI_SCALE
  const atDefault = Math.abs(uiScale - DEFAULT_UI_SCALE) < 0.001

  return (
    <div ref={root} className="app-display-options" style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="bp3-button bp3-icon-cog"
        aria-label="Settings and display options"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={what}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div className="app-view-menu app-display-options__panel bp3-dark" role="dialog" aria-label="Settings and display options">
          <section className="app-display-options__section">
            <h4 className="app-display-options__head">Interface scale</h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="bp3-button bp3-small"
                aria-label="Decrease interface scale"
                disabled={atMin}
                title={atMin ? `Minimum scale reached (${formatUiScale(MIN_UI_SCALE)})` : 'Smaller interface (Ctrl+-)'}
                onClick={() => stepUiScale(-UI_SCALE_STEP)}
              >
                &minus;
              </button>
              <span style={{ minWidth: 42, textAlign: 'center', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                {formatUiScale(uiScale)}
              </span>
              <button
                type="button"
                className="bp3-button bp3-small"
                aria-label="Increase interface scale"
                disabled={atMax}
                title={atMax ? `Maximum scale reached (${formatUiScale(MAX_UI_SCALE)})` : 'Larger interface (Ctrl++)'}
                onClick={() => stepUiScale(UI_SCALE_STEP)}
              >
                +
              </button>
              <button
                type="button"
                className="bp3-button bp3-small"
                disabled={atDefault}
                title={atDefault ? 'Already at 100%' : 'Reset interface scale to 100% (Ctrl+0)'}
                onClick={() => setUiScale(DEFAULT_UI_SCALE)}
              >
                Reset
              </button>
            </div>
          </section>
          {enabled ? (
            <>
              <section className="app-display-options__section">
                <h4 className="app-display-options__head">Show</h4>
                <ViewToggles />
              </section>
              <section className="app-display-options__section">
                <h4 className="app-display-options__head">Translation</h4>
                <TranslationPanel />
              </section>
              <section className="app-display-options__section">
                <h4 className="app-display-options__head">Font size</h4>
                <FontSizeControl />
              </section>
            </>
          ) : (
            <section className="app-display-options__section">
              <div style={{ fontSize: 12, opacity: 0.72, maxWidth: 220 }}>
                {reason ?? 'Open a construct'} for annotation tracks, translation, and base font size.
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
