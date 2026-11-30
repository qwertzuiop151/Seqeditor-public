// The actions a sequence window offers at the right end of its tab row (Sequence Map | Circular Map | Linear Map | Properties).
//
// UI prototype F1 (28.11.2026, a project rule: the more useful a thing, the more prominent): Find had no visible entry anywhere; it was
// reachable only by Ctrl+F, and a first-time user does not know the key. The button opens the SAME popup Ctrl+F opens (DocPane owns
// it), so there is one Find, reached three ways (the key, this button, the Tools menu row "Find in construct").
//
// UI prototype F2: a construct opens with no cut sites (the empty default is the author's decision of 2026-07-14, specialFilters.ts:
// a clean map, cut sites opted into deliberately), and nothing in the window said so or where they are chosen. While the window's
// enzyme set is empty, the row says "No cut sites shown" and offers the Enzymes dialog; once enzymes are chosen, both go away.
//
// UI prototype D1: the choice is per construct and starts empty for every newly opened construct, also after a restart, so the set-up
// user met the empty map on every plasmid. Applying the last set by itself would break FB-32 (a new window does not inherit another
// window's enzymes) and the clean-map default; offering it as ONE click keeps both: "Apply last set (BamHI, XhoI)".
//
// Drawn over the empty right end of OVE's own tab strip (the pane is position:relative), so OVE's tabs are left as they are. Hidden
// while the Find popup is open: the popup sits in the same corner and carries its own close button.
import type { CSSProperties } from 'react'

/** The words for the last set on its button: up to three names, else the count. */
export function lastSetLabel(entries: readonly { label: string; value: string }[]): string {
  const names = entries.map((e) => e.label || e.value)
  return names.length <= 3 ? names.join(', ') : `${names.length} entries`
}

export default function WindowTabRowActions({
  findOpen,
  onFind,
  noEnzymes = false,
  onChooseEnzymes,
  lastSet = null,
  onApplyLastSet,
  folderOffer = null,
  onAddFolder,
  onNotNow,
}: {
  findOpen: boolean
  onFind: () => void
  /** The window's enzyme set is empty, so no cut site is drawn on any of its maps. */
  noEnzymes?: boolean
  onChooseEnzymes?: () => void
  /** The enzyme set chosen last for any construct (D1), offered while this window has none. */
  lastSet?: readonly { label: string; value: string }[] | null
  onApplyLastSet?: () => void
  /** UI prototype e: this window's file lies in a folder that is not a plasmid folder yet; offer exactly that folder (singleFileFolderOffer.ts). */
  folderOffer?: { name: string; count: number | null } | null
  onAddFolder?: () => void
  onNotNow?: () => void
}) {
  if (findOpen) return null
  return (
    <div style={row} className="bp3-dark">
      {folderOffer && onAddFolder && onNotNow && (
        <span className="app-folder-offer" role="status">
          <span>
            Folder <b>{folderOffer.name}</b>{folderOffer.count === null ? '' : `, ${folderOffer.count.toLocaleString('en-US')} sequence file${folderOffer.count === 1 ? '' : 's'}`}
          </span>
          <button type="button" className="bp3-button bp3-small bp3-intent-primary bp3-icon-folder-new" onClick={onAddFolder}>
            Add as plasmid folder
          </button>
          <button type="button" className="bp3-button bp3-small" onClick={onNotNow}>
            Dismiss
          </button>
        </span>
      )}
      {noEnzymes && onChooseEnzymes && (
        <>
          <span style={muted}>No cut sites shown</span>
          {lastSet && lastSet.length > 0 && onApplyLastSet && (
            <button
              type="button"
              className="bp3-button bp3-small bp3-icon-duplicate"
              title={`Show the cut sites of the most recent enzyme set: ${lastSet.map((e) => e.label || e.value).join(', ')}`}
              onClick={onApplyLastSet}
            >
              Apply last set ({lastSetLabel(lastSet)})
            </button>
          )}
          <button type="button" className="bp3-button bp3-small bp3-icon-cut" title="Select the restriction enzymes displayed on the maps" onClick={onChooseEnzymes}>
            Choose enzymes…
          </button>
        </>
      )}
      <button type="button" className="bp3-button bp3-small bp3-icon-search" title="Find a sequence, feature name or note (Ctrl+F)" onClick={onFind}>
        Find
      </button>
    </div>
  )
}

const row: CSSProperties = { position: 'absolute', top: 4, right: 10, zIndex: 40, display: 'flex', alignItems: 'center', gap: 8 }
const muted: CSSProperties = { fontSize: 12, color: 'rgba(255,255,255,0.6)' }
