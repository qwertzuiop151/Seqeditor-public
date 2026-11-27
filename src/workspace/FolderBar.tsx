// The SHARED folder controls: the picked folders as removable chips, "+ Folder", an optional
// Rescan, and — the reason this exists — ONE incomplete-scan notice (a folder that could not be read, a walk that hit a limit).
//
// Quick-open, the library search and the digest comparator all show the user's folders. Before
// this, each drew its own chips and would each have needed its own truncation warning; three
// copies of a warning drift, and a warning that reads differently in two windows is worse than
// none. Project rules.
import type { CSSProperties, ReactNode } from 'react'
import { scanNoticeText, type ScanStopReason, type QuickOpenFolder } from '../io/quickOpen'

/** What a folder walk reported back, as far as the UI cares. */
export interface ScanNoticeState {
  truncated: boolean
  reason: ScanStopReason | null
  /** Folder names that were cut short — named, so the user knows which one to blame. */
  truncatedFolders: string[]
  /** Those of them that could not be listed at all. */
  unreadableFolders?: string[]
}

export function FolderChips({
  folders,
  onRemove,
  onAdd,
  children,
  style,
}: {
  folders: QuickOpenFolder[]
  onRemove: (idx: number) => void
  onAdd: () => void
  /** Extra controls (e.g. Rescan) rendered inside the same bar. */
  children?: ReactNode
  /** Override the bar chrome. The dropdowns want the bordered strip; the library-search window
   *  already sits inside a labelled row and only wants the chips themselves. */
  style?: CSSProperties
}) {
  return (
    <div style={style ? { ...folderBarStyle, ...style } : folderBarStyle}>
      {folders.map((f, i) => (
        <span key={folderChipKey(f, i)} style={chipStyle} title={f.name}>
          <span style={chipNameStyle}>{f.name}</span>
          <button
            type="button"
            aria-label={`Remove folder ${f.name}`}
            title="Remove"
            style={chipXStyle}
            onMouseDown={(e) => {
              e.preventDefault()
              onRemove(i)
            }}
          >
            ×
          </button>
        </span>
      ))}
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-small"
        style={{ fontSize: 11 }}
        onMouseDown={(e) => {
          e.preventDefault()
          onAdd()
        }}
      >
        + Folder
      </button>
      {children}
    </div>
  )
}

/**
 * The incomplete-scan notice. Renders nothing when the scan was complete — so a caller can drop
 * it in unconditionally.
 *
 * Why it exists: a folder walk can end without having seen every file (a folder that cannot be
 * read, a limit of the walk). Returning a short list silently means quick-open just doesn't offer
 * a construct and the library search reports no hits — a wrong answer that looks exactly like a
 * right one. So say it. The sentence is `scanNoticeText` (io/quickOpen.ts).
 *
 * There is no "Scan fully" button any more (22.11.2026): every walk is the whole walk.
 */
export function ScanNotice({ scan }: { scan: ScanNoticeState | null }) {
  const text = scanNoticeText(scan)
  if (!text) return null
  return (
    <div style={noticeStyle} role="status">
      <span>{text}</span>
    </div>
  )
}

/** Stable-ish chip key: the folder path where we have one, so re-ordering doesn't remount chips. */
function folderChipKey(f: QuickOpenFolder, i: number): string {
  return ('__nativePath' in f ? (f as { __nativePath: string }).__nativePath : f.name) + ':' + i
}

const folderBarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
  padding: '6px 8px',
  borderBottom: '1px solid rgba(255,255,255,0.1)',
  alignItems: 'center',
}
// The chip is a flex row: the NAME ellipsizes (own span, min-width:0), the × stays a fixed,
// non-shrinking column at the right so it's always clickable no matter how long the folder name.
const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  fontSize: 11,
  background: 'rgba(255,255,255,0.1)',
  borderRadius: 10,
  padding: '1px 4px 1px 8px',
  maxWidth: 160,
}
const chipNameStyle: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const chipXStyle: CSSProperties = { flex: '0 0 auto', border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 2px' }
const noticeStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  padding: '4px 8px',
  fontSize: 11,
  // Amber: this is a caveat about the data, not a failure — the same emphasis the virtual gel
  // uses for an off-target band.
  background: 'rgba(217,163,74,0.15)',
  borderBottom: '1px solid rgba(217,163,74,0.35)',
  color: '#e8c07d',
}
