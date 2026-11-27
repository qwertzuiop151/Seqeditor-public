// What the canvas shows when no window is open — the first screen a new user sees.
//
// THE SYSTEM (09.10.2026, after two versions that "had no logical system"): the page is
// built from four element kinds, each with ONE look, and nothing else.
//   action       = a Blueprint button. The main one is blue (intent-primary), every other one is
//                  the default grey button. THE MAIN WAY TO OPEN A CONSTRUCT IS THE FIELD (issue
//                  #141, 14.10.2026: the Open file button is actually completely
//                  unnecessary), so the field carries the blue frame and "Open a file…" is grey; with
//                  no folder chosen yet the blue button is "Choose the plasmid folder…", the step
//                  that makes the field work. "Open a file…" stays for a file from outside the folder. Text is never an action; a button is never text. One
//                  action has one word everywhere ("Start"); a condition is said when it bites,
//                  never encoded in the button.
//   explanation  = muted text directly under the thing it explains, shown only while it is needed.
//   condition    = one colour (the orange the Tools menu uses) and one wording.
//   reference    = a place is pointed at with the same element the place has (the Tools button
//                  here IS the Tools button: same classes, opens the same menu).
// Two sections, in the order they are used: OPEN A CONSTRUCT (the real Quick-open field — the
// second instance of the same component, sharing the folder set with the top bar — and the three
// ways to get a document as buttons) and MODULES (the ONE catalogue, moduleCatalog.ts, which the
// Tools menu, the tooltips and the help render too: one column per group, each module one button
// with its name and sentence; no example lines since 30.10.2026, a group's shared property is one
// note under its heading). For a module that needs a construct, Start queues it, the field takes the caret and a
// line under it says what happens next; the module starts on the construct opened next.) No title (the window was just
// opened; its name is in the title bar), no tagline, no colour on text.
// A project rule wording rules apply to every string here.
import { useRef } from 'react'
import QuickOpen, { useQuickOpenState } from './QuickOpen'
import { MODULE_GROUPS } from './moduleCatalog'
import { itemEnabled, runItem, type BarItem, type BarItemCtx } from './barItems'
import WipBadge from '../ui/WipBadge'

export interface WorkspaceEmptyStateProps {
  items: BarItem[]
  ctx: BarItemCtx
  /** Open the file picker (also the fallback where Quick-open is unavailable and renders nothing). */
  onOpenFile: () => void
  onNewSequence: () => void
  /** A module that needs a construct was chosen: remember it and start it on the next opened one. */
  onQueue: (item: BarItem) => void
  onClearQueue: () => void
  /** The module currently waiting for a construct, if any. */
  queued: BarItem | null
}

export default function WorkspaceEmptyState({ items, ctx, onOpenFile, onNewSequence, onQueue, onClearQueue, queued }: WorkspaceEmptyStateProps) {
  const quick = useQuickOpenState()
  const heroInput = useRef<HTMLInputElement | null>(null)

  const listed = items.filter((i) => i.info?.tile)
  const groups = MODULE_GROUPS.map((g) => ({ ...g, rows: listed.filter((i) => i.info?.group === g.id) })).filter((g) => g.rows.length > 0)

  const choose = (item: BarItem) => {
    if (itemEnabled(item, ctx)) {
      runItem(item, ctx)
      return
    }
    onQueue(item)
    // The field is where the answer to "which construct?" is typed; a queued module without the
    // caret there would be a click that did nothing visible.
    const el = heroInput.current
    if (el) {
      el.focus()
      // Click (which opens the list) ONLY when a folder is set. Without one the field's click opens
      // the Windows folder dialog — so "Start" on an oligo tool threw a folder picker at a TA who had
      // one .gbk from an e-mail (newcomer audit 2026-10-10). The queued line below the field names
      // both ways in: by name, or Open a file….
      if (quick.hasFolder) el.click()
    } else onOpenFile()
  }

  return (
    <div className="app-start">
      <div className="app-start__page">
        <section className="app-start__block">
          <h2 className="app-start__h">Open a construct</h2>
          {quick.supported && <QuickOpen variant="hero" inputRef={heroInput} />}
          {/* FIRST START: the two steps, numbered (issue #141, 14.10.2026: "Open by name" does not say
              that the plasmid's name is typed into the search field). Replaces the one-line
              hint that said the same in prose; gone once a folder is set, when the field explains itself. */}
          {quick.supported && !quick.hasFolder && (
            <ol className="app-start__steps">
              <li>Choose the plasmid folder (once; subfolders are included).</li>
              <li>Type part of a construct name, then pick it from the list (Enter opens the top match).</li>
            </ol>
          )}
          {queued && (
            <p className="app-start__queued" role="status">
              <b>{queued.label}</b> starts once a construct is opened.
              <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={onClearQueue}>
                Cancel
              </button>
            </p>
          )}
          <div className="app-start__buttons">
            {quick.supported && !quick.hasFolder && (
              <button type="button" className="bp3-button bp3-intent-primary bp3-icon-folder-shared" onClick={() => void quick.addFolder()}>
                Choose the plasmid folder…
              </button>
            )}
            {/* Grey wherever the field exists: it is the way for a file from OUTSIDE the folder. Blue
                only where there is no field at all (no folder access in this environment). */}
            <button type="button" className={quick.supported ? 'bp3-button bp3-icon-document-open' : 'bp3-button bp3-intent-primary bp3-icon-document-open'} onClick={onOpenFile}>
              Open a file…
            </button>
            <button type="button" className="bp3-button bp3-icon-document" onClick={onNewSequence}>
              New sequence
            </button>
          </div>
          <p className="app-start__hint">Files can also be dropped onto this window.</p>
        </section>

        {/* THE MODULES AS COLUMNS, ONE PER GROUP (30.10.2026: not clear at
            a glance, headings smaller than the module names, poorly structured).
            The size order is the reading order: section heading > group heading > module name >
            sentence. Each module IS its button (name and sentence in one target); the fourteen
            identical "Start" buttons beside a long single column were what made the page read as
            a list to work through instead of a map of what the app does. The second Tools button
            and its line are gone: the Tools button stands in the toolbar, top right. */}
        <section className="app-start__block" aria-labelledby="app-start-modules">
          <h2 id="app-start-modules" className="app-start__h">Modules</h2>
          <div className="app-start__groups">
            {groups.map((g) => (
              <div key={g.id} className="app-start__group">
                <h3 className="app-start__grouphead">{g.label}</h3>
                {g.note && <p className="app-start__groupnote">{g.note}</p>}
                <ul className="app-start__list">
                  {g.rows.map((item) => {
                    const now = itemEnabled(item, ctx)
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="app-start__module"
                          onClick={() => choose(item)}
                          title={now ? `Start ${item.label}` : `${item.label} starts once a construct is opened`}
                        >
                          <span className="app-start__name">
                            {item.label}
                            {item.info?.wip && <WipBadge />}
                          </span>
                          <span className="app-start__what">{item.info?.what}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
