// The shared application top bar — extracted from Workspace.tsx.
// Spec: docs/plans/SeqEditor_TopBar-Redesign_Spec.md (approved 2026-07-24), reworked 2026-11-19.
//
// Structure, left to right:
//   [File ▾] [Save] Quick-open…  <pinned modules…>                      v [gear] ? [Feedback] [Tools ▾]
//    core anchors                 the user's choice, the whole middle     right anchors
// The gear holds the display options of the sequence view (View, Translation, Font size): three
// controls of the bar until 2026-11-19, which had "not earned the room" (DisplayOptions.tsx).
// NOTHING in the middle is fixed: every button there is a pinned module, Enzymes included
// (19.11.2026: it is a module like every other module and gets no
// special treatment).
//
// What holds, and why:
//   1. The bar does not change with the FOCUS. Items that need a sequence window render disabled,
//      never removed. (The old bar grew a button per module whenever a sequence window took focus
//      and wrapped onto a second line, moving the canvas beneath it — which is what ate the first
//      click when picking a primer off the map.)
//   2. Pinned modules that do not fit one row CONTINUE IN A FURTHER ROW (19.11.2026: only a certain
//      number could be pinned). Until then the bar was one row by construction,
//      and what did not fit was measured out and left unrendered, with a "+N" on the Tools button
//      as the only trace. A further row costs canvas height, but it only changes when the user
//      pins or unpins, never with the focus, so a project rule still holds. Same choice as the window
//      tabs (issue #201, v2.16.76).
//   3. The bar does NOT clip: an overflow:hidden here would cut off every popover it hosts.
//   4. Nothing is ever unreachable: the Tools menu lists EVERY module, with its action and whether
//      it is pinned.
//   5. "Pin" means ONE thing: a module as a button in the bar. Every bar item is a module.
import { useEffect, useRef, useState } from 'react'
import { useOutsideClose } from './useOutsideClose'
import { EditorNameContext } from '../editor/editorNameContext'
import { EDITOR_NAME } from '../editor/constants'
import QuickOpen from './QuickOpen'
import { itemEnabled, itemUnavailableReason, runItem, type BarItem, type BarItemCtx } from './barItems'
import { enterTarget, toolsMenuAction } from './toolsMenuAction'
import { MODULE_GROUPS } from './moduleCatalog'
import { moduleNeedsLabel } from '../tools/moduleNeeds'
import { filterBarItems } from './barItemSearch'
import { usePinnedBarItems } from './pinnedBarItems'
import { appVersion } from '../feedback/feedback'
import HelpDialog from './HelpDialog'
import DisplayOptions from './DisplayOptions'
import { moduleUnavailableReason } from '../tools/moduleNeeds'
import WipBadge from '../ui/WipBadge'
import { OPEN_HELP_EVENT, OPEN_TOOLS_MENU_EVENT } from './topBarEvents'

export interface TopBarProps extends BarItemCtx {
  /** The bar's item registry, built once by the Workspace and shared with the start screen. */
  items: BarItem[]
  newSequence: () => void
  openPicker: () => void
  doSave: () => void
  doSaveAs: () => void
  /** Why the window in front cannot be saved now (it holds nothing a file could keep), or null/absent: Save and Save as are greyed out with this as their title. */
  saveBlockedReason?: string | null
  openAnyFile: (file: File) => void
  openFeedback: () => void
}

export default function TopBar(props: TopBarProps) {
  const items = props.items
  // Every item is a module except search-only entries (already permanently in the top bar:
  // Display options gear, Open construct field), which cannot be pinned a second time.
  const modules = items
  const pin = usePinnedBarItems(modules.filter((i) => !i.info?.searchOnly).map((i) => i.id))

  const ctx: BarItemCtx = props
  const sequenceFocused = !!props.focusedId && props.focusedKind === 'sequence'

  // F1 opens the shortcut/module list. It is a TOGGLE on the key rather than open-only, because F1
  // is also how somebody closes it again without reaching for the mouse.
  const [helpOpen, setHelpOpen] = useState(false)
  useEffect(() => {
    const onHelp = () => setHelpOpen((o) => !o)
    window.addEventListener(OPEN_HELP_EVENT, onHelp)
    return () => window.removeEventListener(OPEN_HELP_EVENT, onHelp)
  }, [])

  const pinnedItems = pin.pinned
    .map((id) => modules.find((i) => i.id === id))
    .filter((i): i is BarItem => !!i)

  // A right-click on a pinned module offers to take it out of the bar, where it is seen: the other
  // way to unpin is the Tools menu.
  const [unpinAt, setUnpinAt] = useState<{ item: BarItem; x: number; y: number } | null>(null)
  const unpinMenu = useRef<HTMLDivElement>(null)
  useOutsideClose(unpinMenu, !!unpinAt, () => setUnpinAt(null))
  useEffect(() => {
    if (!unpinAt) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUnpinAt(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [unpinAt])

  const render = (item: BarItem) => item.render(ctx, itemEnabled(item, ctx), itemUnavailableReason(item, ctx))

  return (
    <div className="app-chrome">
      <div className="app-chrome__group app-chrome__core">
        <FileMenu
          newSequence={props.newSequence}
          newDesign={props.newDesign}
          openPicker={props.openPicker}
          doSaveAs={props.doSaveAs}
          saveBlockedReason={props.saveBlockedReason}
        />
        {/* UI prototype F12 (28.11.2026): with no window in front there is nothing to save, so Save is grey and says why (as every
            module button does), instead of answering a press with an orange toast that covered the bar for a minute. */}
        <button
          type="button"
          className="bp3-button bp3-icon-floppy-disk"
          title={props.saveBlockedReason ?? (props.focusedId ? 'Save the active window (Ctrl+S)' : 'Save the active window (Ctrl+S). No window is open.')}
          disabled={!props.focusedId || !!props.saveBlockedReason}
          onClick={props.doSave}
        >
          Save
        </button>
        {/* UI prototype 5: the bar field is the next step while no construct is open and another window is in front (the start screen,
            with its own field, is gone then). */}
        <QuickOpen variant="bar" nextStep={!props.constructId && !!props.focusedId} />
      </div>

      <div className="app-chrome__pinned" data-tour="welcome-modules" data-tour-fit="children">
        {pinnedItems.map((item) => (
          <span
            key={item.id}
            className="app-chrome__item"
            data-item-id={item.id}
            onContextMenu={(e) => {
              e.preventDefault()
              setUnpinAt({ item, x: e.clientX, y: e.clientY })
            }}
          >
            {render(item)}
          </span>
        ))}
      </div>

      {unpinAt && (
        <div
          ref={unpinMenu}
          className="app-view-menu bp3-dark"
          role="menu"
          style={{ position: 'fixed', left: unpinAt.x, top: unpinAt.y }}
        >
          <button
            type="button"
            className="app-view-menu__item app-view-menu__action"
            role="menuitem"
            onClick={() => {
              pin.toggle(unpinAt.item.id)
              setUnpinAt(null)
            }}
          >
            <span className="bp3-icon-unpin" />
            <span>Unpin from toolbar</span>
          </button>
        </div>
      )}

      <div className="app-chrome__group app-chrome__right">
        {/* WHICH BUILD IS THIS — always, not only when a construct is open (issue #122). It lived in
            the sequence window's status bar, which is exactly absent in the case where the question
            is asked most: the app has just started and shows nothing. The top bar is rendered
            unconditionally, and this is the corner a report starts from — the Feedback dialog
            stamps the same number into the issue footer, so what is read and what is filed sit
            beside each other. */}
        <span className="app-chrome__version" title="Application version">
          v{appVersion()}
        </span>
        {/* The display options act on the window in front, so they are wrapped in ITS editor context.
            ALWAYS a Provider, never bare children: switching between the two forms would change the
            element type at this position and remount the gear on every change of focus. With no
            sequence window in front the gear is disabled and reads no context. */}
        <EditorNameContext.Provider value={sequenceFocused && props.focusedId ? props.focusedId : EDITOR_NAME}>
          <DisplayOptions
            enabled={sequenceFocused}
            reason={moduleUnavailableReason('construct', { hasConstruct: sequenceFocused, hasSelection: !!props.hasSelection })}
          />
        </EditorNameContext.Provider>
        {/* THE WAY IN TO THE SHORTCUT LIST, and it has to be a visible button rather than a key.
            The help window exists because nobody could know which keys exist (finding F7) — so
            advertising it as "press F1" is circular, which is exactly what was said when it was
            first saw it. The tooltip carries F1, which is how the shortcut gets learned at all. */}
        {/* UI prototype F9 (28.11.2026): labelled "Help"; a bare 16 px question mark was not read as the way in. */}
        <button
          type="button"
          className="bp3-button bp3-minimal bp3-icon-help"
          data-tour="welcome-help"
          title="Keyboard shortcuts and modules (F1)"
          onClick={() => setHelpOpen(true)}
        >
          Help
        </button>
        <button
          type="button"
          className="bp3-button bp3-minimal bp3-icon-comment"
          title="Report a problem or send feedback (opens a GitHub issue)"
          onClick={props.openFeedback}
        >
          Feedback
        </button>
        <LibraryMenu modules={modules} pinnedItems={pinnedItems} ctx={ctx} pin={pin} />
        <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} items={items} ctx={ctx} />
      </div>
    </div>
  )
}

/** Core file actions, collapsed into one dropdown so they cost one slot instead of four. */
function FileMenu({
  newSequence,
  newDesign,
  openPicker,
  doSaveAs,
  saveBlockedReason,
}: {
  newSequence: () => void
  newDesign: () => void
  openPicker: () => void
  doSaveAs: () => void
  saveBlockedReason?: string | null
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useOutsideClose(root, open, () => setOpen(false))

  const entry = (label: string, hint: string, onClick: () => void, blockedBecause?: string | null) => (
    <button
      type="button"
      className="app-view-menu__item app-view-menu__action"
      disabled={!!blockedBecause}
      title={blockedBecause ?? undefined}
      onClick={() => {
        setOpen(false)
        onClick()
      }}
    >
      <span>{label}</span>
      <span className="app-view-menu__hint">{hint}</span>
    </button>
  )

  return (
    <div ref={root} style={{ position: 'relative', display: 'inline-block' }}>
      <button type="button" className="bp3-button bp3-icon-document" title="New, open, save as" onClick={() => setOpen((o) => !o)}>
        File ▾
      </button>
      {open && (
        <div className="app-view-menu bp3-dark" role="menu">
          {entry('New sequence', 'Ctrl+N', newSequence)}
          {entry('New design', '', newDesign)}
          {entry('Open file…', '', openPicker)}
          {entry('Save as…', '', doSaveAs, saveBlockedReason)}
        </div>
      )}
    </div>
  )
}

/**
 * The Tools menu: every MODULE, pinned or not, with its action and a Pin / Unpin button, and above
 * the list the modules that are in the toolbar right now, in the order of the bar.
 *
 * SEARCH (issue #79 — "when there are 20 soon, it's hard to keep track mentally"): this is the one
 * place that lists every module, so it is where the search goes. The field takes focus when the menu
 * opens, so the menu can be driven entirely from the keyboard: type, Enter runs the top hit, Escape
 * closes. Matching lives in barItemSearch.ts and is tested there.
 *
 * WHAT IS PINNED IS SAID IN ONE PLACE AND IN WORDS (19.11.2026: nothing showed what
 * is pinned and what is not). It was an emoji of 34 px at the end of each
 * row, red when pinned and grey at 45 % when not: a difference of colour alone, spread over three
 * columns. Now the pinned ones stand together at the top, and the marker on a row differs in SHAPE:
 * a pin in a box when pinned, a faint pin without one when not.
 */
function LibraryMenu({
  modules,
  pinnedItems,
  ctx,
  pin,
}: {
  modules: BarItem[]
  /** The pinned modules in the order of the bar. */
  pinnedItems: BarItem[]
  ctx: BarItemCtx
  pin: ReturnType<typeof usePinnedBarItems>
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  useOutsideClose(root, open, () => setOpen(false))

  // A fresh query every time it opens: a leftover filter from ten minutes ago looks like modules
  // have gone missing.
  useEffect(() => {
    if (open) {
      setQuery('')
      searchRef.current?.focus()
    }
  }, [open])

  // Ctrl+Shift+P (Workspace's app-wide listener) opens this menu — which is all that was missing to
  // make it a command palette: it already focuses its search field, filters on what a module is FOR
  // rather than on its name, and runs the top hit on Enter. A TOGGLE, so the same key closes it.
  useEffect(() => {
    const onOpen = () => setOpen((o) => !o)
    window.addEventListener(OPEN_TOOLS_MENU_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_TOOLS_MENU_EVENT, onOpen)
  }, [])

  const hits = filterBarItems(modules, query)

  // No construct open: a module that works on one is NOT greyed out fifteen times over (
  // 09.10. — "a wall of the same line"). It is clickable and does what the start page does: queues
  // the module and asks for the construct. The condition is said ONCE, under the search.
  const noConstruct = !ctx.constructId
  // One decision for a click on a row and for Enter in the search (toolsMenuAction.ts).
  const queues = (item: BarItem) => toolsMenuAction(item, ctx, itemUnavailableReason(item, ctx)) === 'queue'

  const row = (item: BarItem, via: string | null | undefined) => {
    const reason = itemUnavailableReason(item, ctx)
    const enabled = reason === null || queues(item)
    const pinned = pin.isPinned(item.id)
    const what = item.info ? item.info.what : `${item.title}.`
    return (
      <div key={item.id} className="app-bar-library__row">
        <button
          type="button"
          className="app-view-menu__item app-view-menu__action app-bar-library__action"
          disabled={!enabled}
          aria-label={item.title}
          title={
            queues(item)
              ? `${what} Asks for a construct first.`
              : enabled
                ? item.info ? `${what} Input: ${item.needs.target}.` : what
                : `${what} ${reason}.`
          }
          onClick={() => {
            setOpen(false)
            if (queues(item)) {
              ctx.queueItem(item)
              return
            }
            runItem(item, ctx)
          }}
        >
          <span className={`app-bar-library__icon ${item.icon}`} />
          <span className="app-bar-library__text">
            <span className="app-bar-library__label">
              {item.label}
              <WipBadge module={item.id} />
              {via && <span className="app-bar-library__via">{via}</span>}
            </span>
            {/* The catalogue sentence on every row: it is how a newcomer learns what a module is
                once the start screen is gone. A MISSING condition is added under it — on the row,
                not behind a hover, because it says why the row cannot be clicked (
                2026-08-31). With nothing open the menu is browsed, and fifteen rows reading only
                "Open a construct first" would have said nothing about the modules. */}
            {/* N8 (UI prototype 28.11.2026): on a row that cannot be clicked, the reason takes the place of the sentence, in
                readable size and at full strength (it was a 10 px amber line on a row dimmed to half). */}
            {item.info && enabled && <span className="app-bar-library__what">{item.info.what}</span>}
            {!enabled && <span className="app-bar-library__reason">{moduleNeedsLabel(item.needs, reason)}</span>}
          </span>
        </button>
        {/* A small pin, and the SHAPE says the state: pinned = the pin in a box, not pinned = a faint
            pin without one (look "A", chosen on 2026-11-19 from five rendered side by
            side; the button with the word Pin / Unpin of 2.16.79 was rejected as far too large).
            No word on it, so the name is in aria-label and the tooltip. */}
        {!item.info?.searchOnly && (
          <button
            type="button"
            className={`bp3-button bp3-icon-pin app-bar-library__pin${pinned ? ' is-pinned' : ''}`}
            aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
            title={pinned ? `Remove ${item.label} from the toolbar` : `Keep ${item.label} in the toolbar`}
            aria-pressed={pinned}
            onClick={() => pin.toggle(item.id)}
          />
        )}
      </div>
    )
  }

  return (
    <div ref={root} style={{ position: 'relative', display: 'inline-block' }}>
      {/* THE WAY TO EVERY MODULE, and it has to look like one. It was a flat three-dot button at the
          far right — the one place that always lists everything, drawn as an afterthought (UX review
          09.10.2026). Filled and blue (the only primary button in the bar), the same wrench the
          start screen puts over its module list. */}
      <button
        type="button"
        className="bp3-button bp3-intent-primary bp3-icon-wrench app-tools-button"
        title="All modules (Ctrl+Shift+P)"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Tools ▾
      </button>
      {open && (
        <div className="app-view-menu app-bar-library bp3-dark" role="menu">
          <input
            ref={searchRef}
            type="search"
            className="app-bar-library__search"
            value={query}
            placeholder="Search modules by name or purpose"
            aria-label="Search modules"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false)
                return
              }
              if (e.key !== 'Enter') return
              // Enter acts on the first row a click would act on, the way a click would (queue or run).
              const top = enterTarget(hits, ctx, (item) => itemUnavailableReason(item, ctx))
              if (!top) {
                // Nothing a click could act on: Enter says why the first hit cannot run, in a message (UI prototype P10, a project rule); before, it did nothing at all.
                const first = hits[0]?.item
                const why = first ? itemUnavailableReason(first, ctx) : null
                if (first && why) {
                  e.preventDefault()
                  window.toastr?.info(`${why}.`, first.label)
                }
                return
              }
              e.preventDefault()
              setOpen(false)
              if (top.action === 'queue') ctx.queueItem(top.item)
              else runItem(top.item, ctx)
            }}
          />
          <div className="app-bar-library__head">
            {/* What is in the toolbar, in the order of the bar; a cross takes a module out. */}
            <div className="app-bar-library__toolbar" aria-label="Modules in the toolbar">
              <span className="app-bar-library__toolbarlabel">Toolbar</span>
              {pinnedItems.length === 0 && <span className="app-bar-library__toolbarnone">no module pinned</span>}
              {pinnedItems.map((item) => (
                <span key={item.id} className="app-bar-library__chip">
                  <span className={`app-bar-library__icon ${item.icon}`} />
                  {item.label}
                  <button
                    type="button"
                    className="app-bar-library__chipremove bp3-icon-cross"
                    aria-label={`Remove ${item.label} from the toolbar`}
                    title={`Remove ${item.label} from the toolbar`}
                    onClick={() => pin.toggle(item.id)}
                  />
                </span>
              ))}
            </div>
            {noConstruct && (
              <span className="app-bar-library__needs is-missing" style={{ display: 'block', marginLeft: 0, marginTop: 4 }}>
                No construct open: modules that need one ask for it first.
              </span>
            )}
          </div>
          {hits.length === 0 && (
            <div className="app-bar-library__empty">No module matches “{query}”.</div>
          )}
          {/* Grouped while browsing (Find / Digest / Design / Verify / View, from the catalogue), a
              flat ranked list while searching — a search answers "where is X", a group answers
              "what is there". Twenty identical rows answered neither (UX review 09.10.2026). */}
          {/* A PANEL, not a scrolling list (09.10.): wide, the groups laid out in columns, so
              every module is on screen at once. Whoever opens Tools is looking at the menu, not at
              the sequence behind it. */}
          {query.trim() === '' ? (
            <div className="app-bar-library__groups">
              {MODULE_GROUPS.map((g) => ({ label: g.label, rows: hits.filter((h) => h.item.info?.group === g.id && !h.item.info?.searchOnly) }))
                .filter((g) => g.rows.length > 0)
                .map((g) => (
                  <div key={g.label} className="app-bar-library__group">
                    <div className="app-bar-library__grouphead">{g.label}</div>
                    {g.rows.map(({ item, via }) => row(item, via))}
                  </div>
                ))}
            </div>
          ) : (
            <div className="app-bar-library__results">{hits.map(({ item, via }) => row(item, via))}</div>
          )}
        </div>
      )}
    </div>
  )
}
