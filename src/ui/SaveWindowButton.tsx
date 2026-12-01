// The Save button inside a window that is a document of its own: a Golden Gate or Custom cloning assembly, a Designer design. Until 01.12.2026 these windows could be saved only through the Save of the top bar,
// the File menu and Ctrl+S, and nothing in the window said so (his observation: a new user does not know that an assembly or a design can be saved). The button is a normal button (saving is
// optional, never the next required step, so it is not blue), stands in the action row of the window after the buttons that carry the result out, and does what the top bar's Save does: it asks the Workspace
// to save the window in front through ONE event (topBarEvents.ts). It is disabled with the reason the top bar gives while the window holds nothing a file could keep.
import type { CSSProperties } from 'react'
import { SAVE_ACTIVE_WINDOW_EVENT } from '../workspace/topBarEvents'

/** The noun of what the window holds; the label reads "Save assembly" or "Save design". */
export type SavedThing = 'assembly' | 'design'

export default function SaveWindowButton({ what, blockedReason, style }: { what: SavedThing; blockedReason?: string | null; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className="bp3-button bp3-small bp3-icon-floppy-disk"
      disabled={!!blockedReason}
      title={blockedReason ?? `Save this ${what} as a file (Ctrl+S)`}
      style={{ whiteSpace: 'nowrap', ...style }}
      onClick={() => window.dispatchEvent(new Event(SAVE_ACTIVE_WINDOW_EVENT))}
    >
      {`Save ${what}`}
    </button>
  )
}
