// The oligo lists behind ONE button, in every window that uses them (20.11.2026, on the PCR window, whose header carried a whole row of list chips and
// buttons: oligo lists are hardly ever changed, so the whole row was wasted; the variant with one button was chosen, with
// one small menu, the same in every module, where the lists are switched, added, rescanned and cleared).
//
// The button says which lists are searched and how many oligos each holds, so nothing that was visible is lost; the menu is the shared OligoTablePicker (chips with
// their switch and ×, Add table, Add folder, Rescan, Clear all), unchanged. This file only owns the button and the opening and closing, like the gear of the top
// bar (DisplayOptions.tsx). The menu is put on the page body, not inside the window: a module window or a dialog may clip what overflows it.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { OligoTablesApi } from '../io/useOligoTables'
import { isOligoSourceActive } from '../io/oligoTableStore'
import { formatNumber } from '../util/formatNumber'
import { dataLinkClassName } from '../ui/DataLinkButton'
import { useMenuUnderButton } from '../ui/useMenuUnderButton'
import OligoTablePicker from './OligoTablePicker'

/** What the button says: the lists that are searched, each with its count, a list that could not be read said as such, and the switched-off ones counted. Pure. */
export function oligoListsSummary(api: Pick<OligoTablesApi, 'tables' | 'reading'>): string {
  const on = api.tables.filter(isOligoSourceActive)
  const off = api.tables.length - on.length
  if (!api.tables.length) return 'none'
  const parts = on.map((t) => (t.readError ? `${t.name} (not read)` : api.reading && !t.folder && !t.parse.oligos.length ? `${t.name} (reading)` : `${t.name} (${formatNumber(t.parse.oligos.length)})`))
  if (off) parts.push(`${off} switched off`)
  return parts.join(', ')
}

/**
 * The text of the button. While no list is loaded it is the ACTION ("Add oligo table…", a project rule: "Oligo tables: none" read as a status note and a new user did not see that
 * the tables are read in here); with tables it says which ones are searched. Pure.
 */
export function oligoListsButtonLabel(api: Pick<OligoTablesApi, 'tables' | 'reading'>): string {
  return api.tables.length ? `Oligo tables: ${oligoListsSummary(api)}` : 'Add oligo table…'
}

/**
 * The class list of the button: a normal small button (it opens the menu where the lists are added, switched and removed; the next required step of a window is never this button, #61).
 * While no list exists it carries the gold folder-plus icon of the data-link buttons (src/ui/DataLinkButton.tsx, the `linked` look: normal body, gold icon), so the way in is visible
 * without competing with the body of the window. Pure.
 */
export function oligoListsButtonClass(api: Pick<OligoTablesApi, 'tables'>): string {
  return api.tables.length ? 'bp3-button bp3-small' : dataLinkClassName(false, 'small', true)
}

export default function OligoListsButton({ api, style }: { api: OligoTablesApi; style?: CSSProperties }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Placed under the button, kept on screen at the right edge; measured again while open (the window may be moved or resized): the one placement of a menu on the page body.
  const at = useMenuUnderButton(button, panel, open)

  // Closed by Escape or a mousedown outside the button and the menu. The question that removing a list asks (an alert dialog of its own) is not outside.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (!t || button.current?.contains(t) || panel.current?.contains(t) || t.closest?.('[role=alertdialog]')) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=alertdialog]')) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const summary = oligoListsSummary(api)
  const label = oligoListsButtonLabel(api)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={oligoListsButtonClass(api)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={api.tables.length ? `Oligo tables: ${summary}` : 'No oligo table is loaded. Opens the menu where tables are added.'}
        onClick={() => setOpen((o) => !o)}
        style={{ maxWidth: 560, minWidth: 0, ...style }}
      >
        <span className="bp3-button-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </span>
        <span className="bp3-icon-standard bp3-icon-caret-down bp3-align-right" />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="app-view-menu bp3-dark"
            role="dialog"
            aria-label="Oligo tables"
            style={{ position: 'fixed', top: at?.top ?? -9999, left: at?.left ?? -9999, width: 'min(620px, calc(100vw - 16px))', padding: '10px 12px 12px' }}
          >
            <OligoTablePicker api={api} />
          </div>,
          document.body,
        )}
    </>
  )
}
