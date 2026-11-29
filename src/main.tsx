import './shimGlobal' // FIRST — before any OVE-adjacent import resolves
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import '@teselagen/ove/ove.css' // exact export path confirmed empirically in Plan 01 (NOT style.css)
import './index.css'
import { updateEditor } from '@teselagen/ove'
import store from './ove/store'
import { EDITOR_NAME } from './editor/constants'
import { showSequenceMapFirst } from './editor/panels'
import { initEnzymeFilterPersistence, initConstructEnzymeMemory } from './enzymes/enzymeFilterController'
import { resetTranslationsToDefault, setCharWidth, applyCharWidthCssVar } from './seqview/oveTranslation'
import { DEFAULT_CHAR_WIDTH, readStoredCharWidth, effectiveCharWidth } from './seqview/fontSize'
import { genbankTextOf } from './io/exportSequence'
import { installToastClearAll } from './util/toastClearAll'
import { installEnzymeNoteBridge } from './enzymes/enzymeNoteBridge'
import { installEnzymeUniverseBridge } from './enzymes/enzymeUniverseBridge'
import { installErrorLog, recordPreviousRunFindings } from './io/errorLog'
import { installCutsiteCache } from './seqview/cutsiteCacheBridge'
import { installAppearanceColorBridge } from './editor/appearance'
import { installRenameOnlyBridge } from './editor/renameOnlyAnnotation'
import { startLibraryIndexInBackground } from './search/useLibraryIndex'
import App from './App.tsx'

// FIRST of all the installs: from here on, anything the app throws is written down (issue #101's
// sibling problem — an error seen once on a machine 300 km away leaves nothing to read afterwards).
// It only records; a feedback report is what carries it out. See src/io/errorLog.ts.
installErrorLog()
// issue #213: the previous run's quit and stray SeqEditor processes, as the main process found them (electron/quitWitness.cjs).
void recordPreviousRunFindings()

// issue #70: the cut-site dialog that OVE opens on double-click is OVE's own component, so the
// lab's kit number reaches it through a global the bundle patch calls. Install it before anything
// can render. See src/enzymes/enzymeNoteBridge.ts.
installEnzymeNoteBridge()

// issue #121 — a base edit only changes cut sites NEAR it, so OVE is offered a local pass instead
// of recomputing every enzyme over the whole construct on every keystroke. Optional by design: the
// bundle falls back to its own full computation if this was never installed.
// See src/seqview/cutsiteCacheBridge.ts.
installCutsiteCache()

// issue #119 — fill OVE's own enzyme table from the ONE universe, so the bundle paths that never
// see the `additionalEnzymes` prop (the name of a 0-cut enzyme, the custom-enzyme name check, the
// Type IIS group list) stop working off its 267 hard-coded defaults. Before the first render: those
// reads happen while a document window mounts.
installEnzymeUniverseBridge()

// audit finding F3: the OVE fork's annotation dialog asks the app for the colour of an annotation whose type or strand a save
// changed. See src/editor/appearance.ts.
installAppearanceColorBridge()

// A read-only view can offer to rename the bar that was double-clicked: the fork's Edit Feature dialog then makes the Name live (src/editor/renameOnlyAnnotation.ts).
installRenameOnlyBridge()
// issue #48: OVE and @teselagen/ui each install their own toaster + their own "Clear all" handle, so the
// button ends up clearing the wrong (empty) toaster and appears dead. Claim the handle now that
// both have loaded. See util/toastClearAll.ts.
installToastClearAll()

// Default the embedded editor to EDITABLE. OVE boots an editor read-only (the
// toolbar lock toggles it), which is confusing for a daily-driver editor — the
// user expects to edit immediately. Seed readOnly:false once at init; the lock
// toggle still works, and later sequence loads inherit this state.
updateEditor(store, EDITOR_NAME, { readOnly: false })

// Open in SEQUENCE MODE (single column, Sequence Map tab) rather than OVE's
// default two-column circular+sequence split. See src/editor/panels.ts for why
// this must go through updateEditor (the panelsShown prop is inert).
showSequenceMapFirst()

// BL-06: restore the persisted cut-site enzyme filter (or seed the default of
// single cutters + all Type IIS so BsaI/BbsI/Golden-Gate sites show out of the
// box) and keep it in sync with localStorage across reloads. Runs after the
// editor slice exists (created by the updateEditor call above).
initEnzymeFilterPersistence(store)

// issue #68 — remember each CONSTRUCT's displayed cut-site enzymes and bring them back when that
// construct is opened again. The subscription above only ever watched the 'main' editor, while
// every document window is 'doc-N', so a selection made in a real construct was written nowhere.
initConstructEnzymeMemory(store)

// BL-17: DEFAULT = NO translations. OVE ships with translations visible and
// auto-translates every CDS feature; the author does NOT want amino acids until
// asked. Disable the CDS auto-translation + the master translations gate now (the
// slice already has its merged annotationVisibility defaults from the readOnly
// seed above). The Translation control turns frames on explicitly.
resetTranslationsToDefault()

// BL-20: the author wants larger sequence letters. OVE persists its row-view
// charWidth in localStorage and reads it back at init; on first run (nothing
// stored) bump the default up from OVE's stock 9, otherwise respect the choice.
if (readStoredCharWidth() == null) setCharWidth(DEFAULT_CHAR_WIDTH)
// issue #21: seed the base-letter font-scaling CSS var from the effective width (setCharWidth above
// only runs on first run; a stored value must still drive the var).
applyCharWidthCssVar(effectiveCharWidth())

// Dev-only: expose the redux store for live inspection (per project rule —
// instrument OVE behavior live rather than deriving it from the minified
// bundle). Lets the watchdog / console read e.g.
// `__store.getState().VectorEditor[...].selectionLayer`.
if (import.meta.env.DEV) {
  const w = window as unknown as {
    __store?: typeof store
    __updateEditor?: typeof updateEditor
    __genbankTextOf?: typeof genbankTextOf
  }
  w.__store = store
  w.__updateEditor = updateEditor
  // The EXACT text Save writes, reachable from a harness. The SnapGene round-trip work needs to
  // diff "the file we would save" against "the file we opened" after one change, and reproducing
  // the export in the harness would only prove that the copy agrees with itself.
  w.__genbankTextOf = genbankTextOf
}

// NOTE: deliberately NOT wrapped in <React.StrictMode> for M0 — double-invoked
// effects would fire the imperative `updateEditor` call twice and muddy the
// mount/import validation (RESEARCH §Q2 gotcha 5).
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <App />
  </Provider>,
)

// The general folder set is read into the library index in the background, from the first idle moment after the app has painted (29.11.2026:
// Search library began to read only when it was opened). The window then shows the index instead of waiting for it. See
// src/search/useLibraryIndex.ts.
startLibraryIndexInBackground()
