// The one way a methylation caveat is shown, so the digest planner, the comparator and the
// "enzymes cutting here" dialog cannot describe the same enzyme differently.
//
// Amber, not red: this is a caveat about the user's STRAIN, not an error in the construct or in
// the calculation — the same emphasis the virtual gel already uses for an off-target band.
import type { CSSProperties } from 'react'
import { methylationNote, methylationNotes } from './methylation'

/** Badge for ONE enzyme. Renders nothing when the enzyme has no methylation caveat. */
export function MethylationBadge({ enzyme }: { enzyme: string }) {
  const note = methylationNote(enzyme)
  if (!note) return null
  return (
    <span style={badgeStyle} title={note.detail} aria-label={note.detail}>
      {note.badge}
    </span>
  )
}

/**
 * Badges for a whole COMBINATION, e.g. a planner row "BamHI + MboI". Renders nothing when no
 * enzyme in the combination is affected, so it can be dropped into a table cell unconditionally.
 * Each badge names its enzyme, because in a combination "dam-blocked" alone would not say which.
 */
export function MethylationBadges({ enzymes }: { enzymes: readonly string[] }) {
  const notes = methylationNotes(enzymes)
  if (notes.length === 0) return null
  return (
    <>
      {notes.map(({ name, note }) => (
        <span key={name} style={badgeStyle} title={note.detail} aria-label={note.detail}>
          {name}: {note.badge}
        </span>
      ))}
    </>
  )
}

const badgeStyle: CSSProperties = {
  display: 'inline-block',
  marginLeft: 6,
  padding: '0 5px',
  borderRadius: 3,
  fontSize: 10,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  verticalAlign: 'middle',
  background: 'rgba(217,163,74,0.18)',
  border: '1px solid rgba(217,163,74,0.45)',
  color: '#e8c07d',
  cursor: 'help',
}
