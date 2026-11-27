// The SHARED oligo-table chip picker: accumulating removable chips + "Add table…" + "Clear all",
// backed by a hidden file input. Extracted from AnnotatePrimersDialog (issue #36) so the annotate route
// and the PCR-specificity route present the SAME primer-database picker. Purely
// presentational — the state/persistence lives in useOligoTables.
import { useRef, type CSSProperties } from 'react'
import type { OligoTablesApi } from '../io/useOligoTables'
import { oligoSourceId, isOligoSourceActive } from '../io/oligoTableStore'
import { pickFilesNatively, pickViaInput } from '../io/pickFiles'
import { useConfirm } from './confirmService'
import { errorTextOf } from '../io/fileErrorText'

const TABLE_EXTS = ['xlsx', 'csv', 'tsv', 'txt']
// Why the add buttons wait: a disabled button states its condition (issue #197).
const BUSY_REASON = 'A table is being read.'

/**
 * "Add table…", "Add folder…" and "Rescan": the way an oligo list gets INTO the shared set (the one every window that needs primers reads). A fragment, so it joins
 * the flex row of whoever places it: the chip picker below, and the Oligos section of Custom cloning, which chooses a list with pills and must still be able to add one
 * (03.11.2026: an oligo list could not be added; that has to work from the window too).
 */
export function OligoTableAddButtons({ api }: { api: OligoTablesApi }) {
  const { tables, busy, addFiles, addFolder, rescan } = api
  const fileInput = useRef<HTMLInputElement>(null)

  // issue #101 (and #91, the same fault on the same machine): this button used to be a hidden
  // `<input type="file">` and nothing else, and on the institute PC that input opens no picker —
  // the button does nothing at all, with no error to read. Main-process dialogs do open there, so
  // that is the route when one exists; the input stays as the web build's.
  const addTable = () => {
    void pickFilesNatively({ purpose: 'oligo-table', title: 'Add oligo table', extensions: TABLE_EXTS, filterName: 'Oligo tables' })
      .then((files) => {
        if (files === null) return pickViaInput(fileInput.current, 'oligo-table') // web build: no native dialog
        if (files.length) return addFiles(files)
      })
      .catch((err) => window.toastr?.error(errorTextOf(err), 'Could not open the file dialog'))
  }

  return (
    <>
      {/* The label is a JSX expression, so the a11y scanner cannot read it — and neither can
          anything else that reads the source. The aria-label states it outright. */}
      <button type="button" aria-label="Add oligo table" className="bp3-button bp3-small bp3-icon-plus" onClick={addTable} disabled={busy} title={busy ? BUSY_REASON : undefined}>
        {tables.length ? 'Add table…' : 'Add oligo table…'}
      </button>
      <button type="button" className="bp3-button bp3-small bp3-icon-folder-new" onClick={() => void addFolder()} disabled={busy} title={busy ? BUSY_REASON : undefined}>
        Add folder…
      </button>
      {/* Issue #182: the tables are living files; Rescan reads every entry again from its source,
          as the plasmid folders' Rescan does. */}
      {tables.length > 0 && (
        <button type="button" className="bp3-button bp3-small bp3-icon-refresh" onClick={() => void rescan()} disabled={busy} title={busy ? BUSY_REASON : 'Read every table and folder again'}>
          Rescan
        </button>
      )}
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
    </>
  )
}

export default function OligoTablePicker({ api }: { api: OligoTablesApi }) {
  const { tables, removeTable, toggleTable, clear } = api
  const confirm = useConfirm()
  // taking a list out is asked first (review 20.11.2026: the × and "Clear all" acted at once); the file itself is never touched
  const askRemove = (id: string, name: string, folder: boolean) =>
    void confirm({ title: 'Remove this oligo list?', message: `${name} is taken out of the oligo lists. The ${folder ? 'folder' : 'file'} itself stays as it is.`, confirmLabel: 'Remove', danger: true }).then((ok) => ok && removeTable(id))
  const askClear = () =>
    void confirm({ title: 'Remove all oligo lists?', message: `All ${tables.length} oligo lists are taken out. The files and folders themselves stay as they are.`, confirmLabel: 'Remove all', danger: true }).then((ok) => ok && clear())

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {/* Each entry carries a VISIBLE checkbox (2026-10-11): an entry can be switched off without
            being removed (the lab-wide folder, kept for the rare new sequence), and a switch nobody
            can see is a switch only its author knows about. */}
        {tables.map((t) => {
          const id = oligoSourceId(t)
          const on = isOligoSourceActive(t)
          // a list whose file cannot be read holds no oligos and says why (issue #196): the count beside it is 0, not the count of an earlier read
          const what = t.readError
            ? `${t.name}: ${t.readError}`
            : t.folder
              ? `${t.name}: folder, ${t.folder.tables} tables, ${t.parse.oligos.length} oligos`
              : `${t.name} · ${t.parse.oligos.length} oligos`
          return (
            <label key={id} style={{ ...chipStyle, opacity: on ? 1 : 0.5 }} title={`${what}${on ? '' : ' (not searched)'}`}>
              <input type="checkbox" checked={on} onChange={() => toggleTable(id)} aria-label={`Search ${t.name}`} style={chipCheckStyle} />
              {t.folder && <span className="bp3-icon bp3-icon-folder-close" style={{ fontSize: 11, opacity: 0.7 }} />}
              <span style={{ ...chipNameStyle, textDecoration: on ? undefined : 'line-through' }}>{t.name}</span>
              <span style={chipCountStyle}>{t.parse.oligos.length}</span>
              <button
                type="button"
                aria-label={`Remove ${t.name}`}
                title="Remove"
                style={chipXStyle}
                onClick={(e) => {
                  e.preventDefault() // inside a label: the click must not also toggle the checkbox
                  askRemove(id, t.name, !!t.folder)
                }}
              >
                ×
              </button>
            </label>
          )
        })}
        <OligoTableAddButtons api={api} />
        {tables.length > 1 && (
          <button type="button" className="bp3-button bp3-minimal bp3-small" title="Clear all" onClick={askClear}>
            Clear all
          </button>
        )}
      </div>
      {tables.length === 0 && (
        <div style={{ opacity: 0.6, fontSize: 12 }}>.xlsx or .csv with “Oligo Name” and “Sequence” columns; loaded tables are remembered.</div>
      )}
    </div>
  )
}

// Chip = flex row: the NAME ellipsizes (own span, min-width:0), a small oligo count, and a fixed
// non-shrinking × so it stays clickable no matter how long the filename.
const chipStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '2px 4px 2px 6px', maxWidth: 260, cursor: 'pointer' }
const chipCheckStyle: CSSProperties = { margin: 0, flex: '0 0 auto', cursor: 'pointer' }
const chipNameStyle: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const chipCountStyle: CSSProperties = { flex: '0 0 auto', opacity: 0.55, fontSize: 10 }
const chipXStyle: CSSProperties = { flex: '0 0 auto', border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 2px' }
