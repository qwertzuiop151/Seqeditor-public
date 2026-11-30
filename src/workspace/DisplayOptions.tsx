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
import { useEffect, useRef, useState } from 'react'
import { useOutsideClose } from './useOutsideClose'
import { OPEN_DISPLAY_OPTIONS_EVENT } from './topBarEvents'
import ViewToggles from '../editor/ViewMenu'
import TranslationPanel from '../seqview/TranslationControls'
import FontSizeControl from '../seqview/FontSizeControl'

export default function DisplayOptions({
  enabled,
  reason,
}: {
  /** A sequence window is in front; the options are those of its view. */
  enabled: boolean
  /** Why not, said in the tooltip of the disabled gear (a grey button has nowhere else to say it). */
  reason: string | null
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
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
  // The window in front changed to one without a sequence view: the options have nothing to act on.
  useEffect(() => {
    if (!enabled) setOpen(false)
  }, [enabled])

  const what = 'Display options: annotation tracks, translation, font size'
  return (
    <div ref={root} className="app-display-options" style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="bp3-button bp3-icon-cog"
        aria-label="Display options"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={enabled ? what : `${what}. ${reason ?? 'Not available'}.`}
        disabled={!enabled}
        onClick={() => setOpen((o) => !o)}
      />
      {open && enabled && (
        <div className="app-view-menu app-display-options__panel bp3-dark" role="dialog" aria-label="Display options">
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
        </div>
      )}
    </div>
  )
}
