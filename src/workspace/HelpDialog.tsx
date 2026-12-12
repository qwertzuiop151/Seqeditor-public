// The help window requested on 2026-08-26 (a short F1 help window), built 2026-08-31.
//
// It answers the two questions the inventory found nothing in the app answering:
//
//   1. WHICH KEYS EXIST. Five shortcuts were named in scattered tooltips and nowhere collected, and
//      this app has no menu bar (issue #28) — so for Find, the shortcut is not the fast path, it is
//      the only path. The list is data (`keyboardPaths.ts`), so a key that is named here can be
//      checked against the ones that are actually bound.
//   2. WHAT EACH MODULE ACTS ON. Every module already declares `needs.target` since v2.0.1 ("a
//      selected coding range", "two or more constructs"); until now that sentence was visible only
//      while the module menu was open. The items are passed IN rather than imported, so this window
//      cannot drift from the bar — there is one list of modules, and both read it.
//
// Deliberately NOT a manual: no prose about what a digest is, no screenshots, nothing that would
// have to be maintained against the app. Two tables and a version number.
import type { ReactNode } from 'react'
import Overlay from './Overlay'
import { KEYBOARD_PATHS } from './keyboardPaths'
import { itemUnavailableReason, type BarItem, type BarItemCtx } from './barItems'
import { CHROME_BORDER, CHROME_MUTED, CHROME_TEXT } from '../ui/chromeColors'
import { appVersion } from '../feedback/feedback'
import { TOUR_RESTART_EVENT } from '../tour/toursEnabled'

export default function HelpDialog({
  open,
  onClose,
  items,
  ctx,
}: {
  open: boolean
  onClose: () => void
  items: BarItem[]
  ctx: BarItemCtx
}) {
  if (!open) return null
  return (
    <Overlay onDismiss={onClose} variant="top">
      <div className="app-help" role="dialog" aria-label="Keyboard shortcuts and modules">
        <div className="app-help__head">
          <strong style={{ fontSize: 15 }}>Shortcuts and modules</strong>
          <span style={{ color: CHROME_MUTED, fontSize: 12 }}>SeqEditor {appVersion()}</span>
          {/* The tours (src/tour/) start by themselves once; this is the way to see them again: the welcome tour now, the module tours at each module's next opening. */}
          <button
            type="button"
            className="bp3-button bp3-small"
            onClick={() => {
              onClose()
              window.dispatchEvent(new Event(TOUR_RESTART_EVENT))
            }}
          >
            Show tours again
          </button>
          <button type="button" className="bp3-button bp3-minimal bp3-icon-cross" aria-label="Close" onClick={onClose} />
        </div>

        <div className="app-help__body">
          <Section title="Keyboard">
            {KEYBOARD_PATHS.map((group) => (
              <div key={group.title} style={{ marginBottom: 14 }}>
                <div style={{ color: CHROME_MUTED, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  {group.title}
                </div>
                <table className="app-help__table">
                  <tbody>
                    {group.paths.map((p) => (
                      <tr key={p.keys}>
                        <td className="app-help__keys">{p.keys}</td>
                        <td>{p.what}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </Section>

          <Section title="Modules">
            {/* The target is what the module acts on; it is shown even when the module is
                available, because that is the sentence somebody needs BEFORE clicking. When it
                cannot run right now, the row says what is missing instead — the same rule the
                module menu follows, from the same declaration (tools/moduleNeeds.ts). */}
            <table className="app-help__table">
              <tbody>
                {items.filter((i) => !i.info?.searchOnly).map((item) => {
                  const reason = itemUnavailableReason(item, ctx)
                  return (
                    <tr key={item.id}>
                      <td className="app-help__module">{item.label}</td>
                      <td style={{ color: reason ? CHROME_MUTED : CHROME_TEXT }}>
                        {/* The catalogue sentence first (what it does), then what it acts on. */}
                        {item.info?.what ? `${item.info.what} ` : ''}
                        <span style={{ color: CHROME_MUTED }}>{reason ? `${reason}.` : item.info ? `Input: ${item.needs.target}.` : ''}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div style={{ color: CHROME_MUTED, fontSize: 12, marginTop: 8, borderTop: `1px solid ${CHROME_BORDER}`, paddingTop: 8 }}>
              Every module is also searchable by what it does: Ctrl+Shift+P, then a word like
              “gel”, “mispriming” or “repeat”.
            </div>
          </Section>
        </div>
      </div>
    </Overlay>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="app-help__section">
      <h3 className="app-help__section-title">{title}</h3>
      {children}
    </section>
  )
}
