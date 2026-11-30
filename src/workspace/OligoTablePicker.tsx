// The SHARED oligo-table chip picker: accumulating removable chips + "Add table…" + "Clear all",
// backed by a hidden file input. Extracted from AnnotatePrimersDialog (issue #36) so the annotate route
// and the PCR-specificity route present the SAME primer-database picker. Purely
// presentational — the state/persistence lives in useOligoTables.
import { useRef, type CSSProperties } from 'react'
import type { OligoTablesApi } from '../io/useOligoTables'
import { oligoSourceId, isOligoSourceActive, type StoredOligoTable } from '../io/oligoTableStore'
import { pickFilesNatively, pickViaInput } from '../io/pickFiles'
import { useConfirm } from './confirmService'
import { errorTextOf } from '../io/fileErrorText'
import DataLinkButton from '../ui/DataLinkButton'

const TABLE_EXTS = ['xlsx', 'csv', 'tsv', 'txt']
// Why the add buttons wait: a disabled button states its condition (issue #197).
export const BUSY_REASON = 'A table is being read.'

/** What an oligo table has to look like and what happens to it, said once: the empty states of the windows and the menu of the oligo-tables button show this sentence. */
export const OLIGO_LIST_FORMAT = 'Accepted formats: .xlsx, .csv, .tsv. Required columns: Oligo Name, Sequence. Added tables persist between sessions.'

/**
 * Adding a file to the oligo lists: the native file dialog when the app has one, else the web build's file input. ONE route for "Add table…" and for the button of a list whose file
 * could not be read ("Choose file…"), so the two cannot drift apart. `input` is the hidden file input the web build needs; whoever places `pick` renders it once.
 */
export function useOligoFilePicking(api: OligoTablesApi) {
  const { addFiles } = api
  const fileInput = useRef<HTMLInputElement>(null)
  // issue #101 (and #91, the same fault on the same machine): this button used to be a hidden
  // `<input type="file">` and nothing else, and on the institute PC that input opens no picker —
  // the button does nothing at all, with no error to read. Main-process dialogs do open there, so
  // that is the route when one exists; the input stays as the web build's.
  const pick = () => {
    void pickFilesNatively({ purpose: 'oligo-table', title: 'Add oligo table', extensions: TABLE_EXTS, filterName: 'Oligo tables' })
      .then((files) => {
        if (files === null) return pickViaInput(fileInput.current, 'oligo-table') // web build: no native dialog
        if (files.length) return addFiles(files)
      })
      .catch((err) => window.toastr?.error(errorTextOf(err), 'Could not open the file dialog'))
  }
  const input = (
    <input
      ref={fileInput}
      type="file"
      accept=".xlsx,.csv,.tsv,.txt"
      multiple
      style={{ display: 'none' }}
      onChange={(e) => {
        const fs = e.target.files ? Array.from(e.target.files) : []
        e.target.value = '' // allow re-picking the same file(s)
        if (fs.length) void addFiles(fs)
      }}
    />
  )
  return { pick, input }
}

/**
 * "Add table…", "Add folder…" and "Rescan": the way an oligo list gets INTO the shared set (the one every window that needs primers reads). A fragment, so it joins
 * the flex row of whoever places it: the chip picker below, and the Oligos section of Custom cloning, which chooses a list with pills and must still be able to add one
 * (03.11.2026: an oligo list could not be added; that has to work from the window too).
 * `primary`: adding a list is the next required step of the window: the blue button of the main action, in the full size of an empty state; `compact` keeps the small size
 * of a row of controls (the line beside the list tiles of the Oligos section).
 */
export function OligoTableAddButtons({ api, primary = false, compact = false }: { api: OligoTablesApi; primary?: boolean; compact?: boolean }) {
  const { tables, busy, addFolder, rescan } = api
  const { pick, input } = useOligoFilePicking(api)
  const size = primary && !compact ? 'normal' : 'small'
  // Both are the way the user's own data comes in, so both are data-link buttons (src/ui/DataLinkButton.tsx, UI prototype G1): gold while no list exists (the invitation),
  // the normal look with a gold icon once one does, and blue (the one next required step, a project rule) for the table button of a window that cannot go on without a list.
  // Beside that blue button the folder button is the quiet one (normal look, gold icon): gold is the louder colour on the dark window and, side by side, took the eye from the next step (#59: the more useful, the more prominent).
  const linked = tables.length > 0

  return (
    <>
      <DataLinkButton what={linked ? 'table' : 'oligo table'} next={primary} linked={linked} size={size} onClick={pick} disabled={busy} title={busy ? BUSY_REASON : undefined} />
      <DataLinkButton what="folder" linked={linked || primary} size={size} onClick={() => void addFolder()} disabled={busy} title={busy ? BUSY_REASON : undefined} />
      {/* Issue #182: the tables are living files; Rescan reads every entry again from its source,
          as the plasmid folders' Rescan does. */}
      {linked && (
        <button type="button" className={`bp3-button${size === 'small' ? ' bp3-small' : ''} bp3-icon-refresh`} onClick={() => void rescan()} disabled={busy} title={busy ? BUSY_REASON : 'Read every table and folder again'}>
          Rescan
        </button>
      )}
      {input}
    </>
  )
}

/**
 * Taking a list out is asked first (review 20.11.2026: the × and "Clear all" acted at once); the file itself is never touched. ONE question for every place
 * that shows the lists as chips (the picker's menu and the start screen's row).
 */
export function useAskRemoveOligoList(api: Pick<OligoTablesApi, 'removeTable'>) {
  const confirm = useConfirm()
  return (t: StoredOligoTable) =>
    void confirm({ title: 'Remove this oligo table?', message: `${t.name} is taken out of the oligo tables. The ${t.folder ? 'folder' : 'file'} itself stays as it is.`, confirmLabel: 'Remove', danger: true }).then(
      (ok) => ok && api.removeTable(oligoSourceId(t)),
    )
}

/**
 * One list as a chip: its name, how many oligos it holds, a × that removes it. With `onToggle` the chip carries a VISIBLE checkbox (2026-10-11): an entry can be switched off without
 * being removed (the lab-wide folder, kept for the rare new sequence), and a switch nobody can see is a switch only its author knows about. Without it the chip only
 * names the list (the start screen, where the lists are not managed).
 */
export function OligoListChip({ t, onRemove, onToggle }: { t: StoredOligoTable; onRemove: () => void; onToggle?: () => void }) {
  const on = isOligoSourceActive(t)
  // a list whose file cannot be read holds no oligos and says why (issue #196): the count beside it is 0, not the count of an earlier read
  const what = t.readError
    ? `${t.name}: ${t.readError}`
    : t.folder
      ? `${t.name}: folder, ${t.folder.tables} tables, ${t.parse.oligos.length} oligos`
      : `${t.name} · ${t.parse.oligos.length} oligos`
  const Root = onToggle ? 'label' : 'span'
  return (
    <Root style={{ ...chipStyle, ...(onToggle ? null : { cursor: 'default' }), opacity: on ? 1 : 0.5 }} title={`${what}${on ? '' : ' (not searched)'}`}>
      {onToggle && <input type="checkbox" checked={on} onChange={onToggle} aria-label={`Search ${t.name}`} style={chipCheckStyle} />}
      {t.folder && <span className="bp3-icon bp3-icon-folder-close" style={{ fontSize: 11, opacity: 0.7 }} />}
      <span style={{ ...chipNameStyle, textDecoration: on ? undefined : 'line-through' }}>{t.name}</span>
      {/* a list whose file could not be read says so in words beside its name (the start screen has no other sign), not a 0 that reads as an empty list */}
      <span style={t.readError ? chipNotReadStyle : chipCountStyle}>{t.readError ? 'not read' : t.parse.oligos.length}</span>
      <button
        type="button"
        aria-label={`Remove ${t.name}`}
        title="Remove"
        style={chipXStyle}
        onClick={(e) => {
          e.preventDefault() // inside a label: the click must not also toggle the checkbox
          onRemove()
        }}
      >
        ×
      </button>
    </Root>
  )
}

export default function OligoTablePicker({ api }: { api: OligoTablesApi }) {
  const { tables, toggleTable, clear } = api
  const confirm = useConfirm()
  const askRemove = useAskRemoveOligoList(api)
  const askClear = () =>
    void confirm({ title: 'Remove all oligo tables?', message: `All ${tables.length} oligo tables are taken out. The files and folders themselves stay as they are.`, confirmLabel: 'Remove all', danger: true }).then((ok) => ok && clear())

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {tables.map((t) => (
          <OligoListChip key={oligoSourceId(t)} t={t} onToggle={() => toggleTable(oligoSourceId(t))} onRemove={() => askRemove(t)} />
        ))}
        <OligoTableAddButtons api={api} />
        {tables.length > 1 && (
          <button type="button" className="bp3-button bp3-minimal bp3-small" title="Clear all" onClick={askClear}>
            Clear all
          </button>
        )}
      </div>
      {/* What a list has to look like is the one thing a first-time user needs to read here: full contrast, not a faint note. */}
      {tables.length === 0 && <div style={{ fontSize: 12 }}>{OLIGO_LIST_FORMAT}</div>}
    </div>
  )
}

// Chip = flex row: the NAME ellipsizes (own span, min-width:0), a small oligo count, and a fixed
// non-shrinking × so it stays clickable no matter how long the filename.
const chipStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '2px 4px 2px 6px', maxWidth: 260, cursor: 'pointer' }
const chipCheckStyle: CSSProperties = { margin: 0, flex: '0 0 auto', cursor: 'pointer' }
const chipNameStyle: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const chipCountStyle: CSSProperties = { flex: '0 0 auto', opacity: 0.55, fontSize: 10 }
const chipNotReadStyle: CSSProperties = { flex: '0 0 auto', color: '#f0c987', fontSize: 10 }
const chipXStyle: CSSProperties = { flex: '0 0 auto', border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 2px' }
