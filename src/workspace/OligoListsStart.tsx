// What a window shows INSTEAD OF an empty result while no oligo list is loaded, and when a list could not be read ("Oligo lists: none" is an invitation to act, not a status
// note; every window answers "what do I do now" in every state). The way a list gets in is the existing one (OligoTableAddButtons, the file dialog and the folder walk of
// useOligoTables); this file only puts it where the result will appear, as the blue button of the next required step (#61), with the sentence that says what the window does with a list and
// the one sentence about the file format (OLIGO_LIST_FORMAT, the same the menu of the oligo-lists button prints).
import type { CSSProperties, ReactNode } from 'react'
import type { OligoTablesApi } from '../io/useOligoTables'
import { unreadableListsLine } from '../io/oligoListsState'
import { BUSY_REASON, OLIGO_LIST_FORMAT, OligoTableAddButtons, useOligoFilePicking } from './OligoTablePicker'
import DataLinkButton from '../ui/DataLinkButton'

const muted: CSSProperties = { opacity: 0.6, fontSize: 12 }
const amber: CSSProperties = {
  background: 'rgba(232,163,61,0.12)',
  border: '1px solid rgba(232,163,61,0.4)',
  color: '#f0c987',
  borderRadius: 4,
  padding: '7px 9px',
  fontSize: 12,
  lineHeight: 1.4,
}

/**
 * The empty state of a window that works on the oligo lists: `what` says what the window does with a list (one sentence, scientific English), then the blue "Add oligo table…" and the
 * quiet "Add folder…" (data-link buttons), the format line, and `children` (what else the window offers without a list, e.g. a button that designs primers instead).
 */
export default function OligoListsStart({ api, what, children }: { api: OligoTablesApi; what: string; children?: ReactNode }) {
  return (
    <div role="group" aria-label="Oligo tables" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
      <div style={{ fontSize: 13 }}>{what}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <OligoTableAddButtons api={api} primary />
        {children}
      </div>
      <div style={muted}>{OLIGO_LIST_FORMAT}</div>
    </div>
  )
}

/**
 * The line of a list whose file could not be read: the amber note with the reason in words and, beside it, the button that adds the file again. Nothing is shown while every searched
 * list was read. The search goes on with the lists that were read (forbids an older copy), and the line says so; before, the only sign was a cut-off button text and the error log.
 */
export function OligoListsNotice({ api }: { api: OligoTablesApi }) {
  const line = unreadableListsLine(api)
  const { pick, input } = useOligoFilePicking(api)
  if (!line) return null
  return (
    <div role="status" style={{ ...amber, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      <span style={{ minWidth: 0, flex: '1 1 260px', overflowWrap: 'anywhere' }}>{line}</span>
      {/* A way for the user's own data to come in, like "Add oligo table…" (the same route, useOligoFilePicking): the data-link button. Gold, never blue: the link to this file is
          broken (the invitation), but the search goes on without it and other buttons of the window may be the next required step (never two blues). */}
      <DataLinkButton what="file" size="small" onClick={pick} disabled={api.busy} title={api.busy ? BUSY_REASON : 'Add the table file again from its current location'} />
      {input}
    </div>
  )
}
