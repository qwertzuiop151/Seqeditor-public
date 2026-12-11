// The "Add to" button of a result row of Search library, with its small menu (issue #219, 29.11.2026, his wish: add a feature or another result directly from the result list to Custom
// cloning and to a Designer block). The menu offers what the right-click menu of a map offers, built by the same function at the moment it opens (`addToMenuItems`: "Add to Custom cloning" or,
// while a block waits for a sequence, that block; the blocks of the open designs), and every entry ends in the one route that makes and places a part (addLibraryHitToCloning.ts).
// The menu stands on the page body (the result list scrolls and would clip it), placed by the one placement of such menus (ui/useMenuUnderButton.ts).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { addToMenuItems, type BlockMenuItem } from '../designer/designBlockMenu'
import { replacePartMenuItems } from '../tools/cloning/addToAssembly'
import type { QuickOpenFolder } from '../io/quickOpen'
import { useMenuUnderButton } from '../ui/useMenuUnderButton'
import { isActivationKey } from '../util/keyActivate'
import { addHitToAssembly, addHitToBlock, replaceHitInAssembly } from './addLibraryHitToCloning'
import type { FlatHit, SearchMode } from './librarySearch'

/** The text of the button; the menu it opens carries the full names of the destinations. */
export const ADD_BUTTON_LABEL = 'Add to'

/**
 * Enter and Space on the button or in the menu are for the button or the entry, not for the result row they are drawn in (the row opens the construct on Enter, a member row on Space too). Every
 * other key goes on: Escape has to reach the document, where the open menu listens for it.
 */
const keepFromRow = (e: { key: string; stopPropagation: () => void }) => {
  if (isActivationKey(e)) e.stopPropagation()
}

/** What the button says when held over: the destinations, and from which file the stretch is taken (the first of a group of identical finds is the one the row stands for). */
export function addButtonTitle(file: string, matches: number): string {
  return matches > 1 ? `Add to Custom cloning or a Designer block, from ${file} (first of ${matches} matches)` : `Add to Custom cloning or a Designer block, from ${file}`
}

/** The entries of the menu in reading order: an entry with a submenu stands as a heading, its entries indented under it. */
export function flattenMenu(items: BlockMenuItem[], depth = 0): { text: string; depth: number; onClick?: () => void; heading: boolean }[] {
  return items.flatMap((i) => [{ text: i.text, depth, onClick: i.onClick, heading: !!i.submenu }, ...(i.submenu ? flattenMenu(i.submenu, depth + 1) : [])])
}

export default function AddHitMenu({ hit, mode, folders, matches = 1 }: { hit: FlatHit; mode: SearchMode; folders: QuickOpenFolder[]; matches?: number }) {
  const [items, setItems] = useState<BlockMenuItem[] | null>(null)
  const open = items !== null
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const firstEntry = useRef<HTMLButtonElement>(null)
  const at = useMenuUnderButton(button, panel, open, 260)
  const close = () => setItems(null)

  // Closed by Escape or a mousedown outside the button and the menu; the focus goes back to the button. The menu stands at the end of the page, outside the order of the keys: the focus goes into it when
  // it opens (the first entry), so that the keyboard reaches the entries.
  useEffect(() => {
    if (!open) return
    firstEntry.current?.focus?.({ preventScroll: true })
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null
      if (t && (button.current?.contains(t) || panel.current?.contains(t))) return
      setItems(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setItems(null)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // The entries are built when the menu opens, from the designs that are open then, so that a menu never offers a block that is gone.
  const toggle = () =>
    setItems((cur) =>
      cur
        ? null
        : [
            ...addToMenuItems(
              (memberId) => void (memberId ? addHitToAssembly(folders, hit, mode, memberId) : addHitToAssembly(folders, hit, mode)),
              (designKey, blockId) => void addHitToBlock(folders, hit, mode, designKey, blockId),
            ),
            ...replacePartMenuItems((partId, memberId) => void replaceHitInAssembly(folders, hit, mode, partId, memberId)),
          ],
    )

  return (
    <>
      <button
        ref={button}
        type="button"
        className="bp3-button bp3-small app-hit-add"
        style={{ whiteSpace: 'nowrap' }}
        aria-haspopup="menu"
        aria-expanded={open}
        title={addButtonTitle(hit.record.displayName, matches)}
        // the row answers a click and Enter by opening the construct: neither is meant for this button (keepFromRow)
        onClick={(e) => {
          e.stopPropagation()
          toggle()
        }}
        onKeyDown={keepFromRow}
      >
        <span className="bp3-button-text">{ADD_BUTTON_LABEL}</span>
        <span className="bp3-icon-standard bp3-icon-caret-down bp3-align-right" />
      </button>
      {items &&
        createPortal(
          // a portal passes the events of its content on to the row it is rendered in: stopped here, so that choosing an entry does not also open the construct
          <div
            ref={panel}
            className="app-view-menu bp3-dark"
            role="menu"
            aria-label="Add to"
            style={{ position: 'fixed', top: at?.top ?? -9999, left: at?.left ?? -9999 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={keepFromRow}
          >
            {flattenMenu(items).map((row, i, all) =>
              row.heading ? (
                <div key={i} className="app-view-menu__item" role="presentation" style={{ paddingLeft: 8 + row.depth * 14, opacity: 0.6, cursor: 'default', pointerEvents: 'none' }}>
                  {row.text}
                </div>
              ) : (
                <button
                  key={i}
                  ref={i === all.findIndex((r) => !r.heading) ? firstEntry : undefined}
                  type="button"
                  role="menuitem"
                  className="app-view-menu__item app-view-menu__action"
                  style={{ paddingLeft: 8 + row.depth * 14 }}
                  onClick={() => {
                    close()
                    button.current?.focus?.()
                    row.onClick?.()
                  }}
                >
                  {row.text}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
