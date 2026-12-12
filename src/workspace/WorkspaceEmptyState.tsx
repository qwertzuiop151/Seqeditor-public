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
// second instance of the same component, sharing the folder set with the top bar — the oligo lists
// as a row like the folder row, and the three ways to get a document as buttons) and MODULES (the ONE catalogue, moduleCatalog.ts, which the
// Tools menu, the tooltips and the help render too: the groups in three balanced columns, each module one button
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
import ChooseFolderButton from './ChooseFolderButton'
import DataLinkButton from '../ui/DataLinkButton'
import { isDocumentKey, useRecentConstructs } from '../io/recentConstructs'
import { startSteps, stepsAreNumbered } from './startScreenSteps'

const OPEN_FILE_TITLE = 'Open a single sequence file (GenBank, FASTA, .sbd, SnapGene, .ab1)'
import { useOligoTables } from '../io/useOligoTables'
import OligoListsRow from './OligoListsRow'
import { BUSY_REASON, OLIGO_LIST_FORMAT, useOligoFilePicking } from './OligoTablePicker'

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
  // The oligo lists are the second thing a new user sets up once (UI prototype, a project rule): the shared set every window reads, shown here like the folder.
  // No list yet = the optional numbered step with its small gold button; a list = its chip in the Oligo lists row.
  const oligos = useOligoTables(true)
  const addList = useOligoFilePicking(oligos)
  const noList = oligos.tables.length === 0
  // A construct opened by name before (the recently-opened list) means the name field is known; that step is done.
  const recents = useRecentConstructs()
  const steps = quick.supported ? startSteps({ hasFolder: quick.hasFolder, openedByName: recents.recent.some((k) => !isDocumentKey(k)), hasList: !noList }) : []
  // The optional oligo-table step, the same in the numbered list and alone (without a number) when it is the only step left.
  const oligoStep = (
    <div className="app-start__step app-start__step--row">
      <DataLinkButton what="oligo table" size="small" onClick={addList.pick} disabled={oligos.busy} title={oligos.busy ? BUSY_REASON : OLIGO_LIST_FORMAT} />
      <span className="app-start__steplater">(optional; .xlsx, .csv or .tsv)</span>
      {addList.input}
    </div>
  )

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
          {/* THE NUMBERED STEPS, DYNAMIC (UI prototype f, 29.11.2026; the user on prototype e: the numbered steps of prototype c led to what has to be
              done, and a done step is simply removed). Only the steps still to do are listed (startScreenSteps.ts), numbered as they remain; the first
              carries the one blue action (#61): the folder button, or the name field once a folder is chosen (the field shows the indexing progress
              while the folder is read). The oligo list is optional and keeps its gold data-link look. With nothing left, no list: the set-up screen,
              name field first, then the Folder and Oligo lists rows. */}
          {quick.supported && quick.hasFolder && !steps.includes('open') && <QuickOpen variant="hero" inputRef={heroInput} />}
          {steps.length > 0 && !stepsAreNumbered(steps) && <div className="app-start__steps--single">{oligoStep}</div>}
          {steps.length > 0 && stepsAreNumbered(steps) && (
            <ol className="app-start__steps app-start__steps--dynamic">
              {steps.map((step) =>
                step === 'folder' ? (
                  <li key={step}>
                    <div className="app-start__step">
                      <ChooseFolderButton large onChoose={() => void quick.addFolder()} dataTour="welcome-folder" />
                      <p className="app-start__choicewhat">Indexes every sequence file in the folder and its subfolders; any construct opens by name.</p>
                    </div>
                  </li>
                ) : step === 'open' ? (
                  <li key={step}>
                    <div className="app-start__step">
                      {quick.hasFolder ? <QuickOpen variant="hero" inputRef={heroInput} /> : <span className="app-start__steplater">Open a construct by name</span>}
                    </div>
                  </li>
                ) : (
                  <li key={step}>{oligoStep}</li>
                ),
              )}
            </ol>
          )}
          {!noList && <OligoListsRow api={oligos} />}
          {queued && (
            <p className="app-start__queued" role="status">
              <b>{queued.label}</b> starts once a construct is opened.
              <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={onClearQueue}>
                Cancel
              </button>
            </p>
          )}
          {quick.supported && !quick.hasFolder ? (
            // Folder first (UI prototype e): opening a single file is a small, quiet button below the steps; a file opened that way offers its own
            // folder in its window (singleFileFolderOffer.ts).
            <div className="app-start__buttons app-start__singlefile">
              <button type="button" className="bp3-button bp3-small bp3-icon-document-open" onClick={onOpenFile} title={OPEN_FILE_TITLE}>
                Open a single file…
              </button>
              <button type="button" className="bp3-button bp3-small bp3-icon-document" onClick={onNewSequence}>
                New sequence
              </button>
            </div>
          ) : (
            <>
              <div className="app-start__buttons">
                {/* G1: a file of the user's comes in here: the data-link look (gold), blue where it is the only way (no field).
                    SEARCH FIRST (the user on the prototype, 28.11.2026; a project rule over G1): once the folder is chosen, typing a name is
                    far more practical than picking a file, so the field is the next step and these two become small normal buttons (the
                    data link exists, so "Add file…" keeps only its gold icon). */}
                <DataLinkButton what="file" next={!quick.supported} linked={quick.hasFolder} size={quick.hasFolder ? 'small' : 'normal'} onClick={onOpenFile} title={OPEN_FILE_TITLE} />
                <button type="button" className={quick.hasFolder ? 'bp3-button bp3-small bp3-icon-document' : 'bp3-button bp3-icon-document'} onClick={onNewSequence}>
                  New sequence
                </button>
              </div>
              <p className="app-start__hint">Files can also be dropped onto this window.</p>
            </>
          )}
        </section>

        {/* THE MODULES AS COLUMNS OF GROUPS (30.10.2026: not clear at
            a glance, headings smaller than the module names, poorly structured; 03.12.2026: the groups flow into
            three balanced columns, none split between two, see `.app-start__groups` in index.css).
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
                            <span className={`app-start__icon ${item.icon}`} aria-hidden="true" />
                            {item.label}
                            <WipBadge module={item.id} />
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
