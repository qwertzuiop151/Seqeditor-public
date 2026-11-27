// Sequence-first panel layout control.
//
// The author wants a construct to OPEN in sequence mode (the row-based base
// editor) — NOT the circular/plasmid map — and then switch to the Circular Map
// or Linear Map from tabs. OVE's default layout is a two-column split
// ([circular|rail] + [sequence|properties]); we collapse that to ONE column
// with the Sequence Map active.
//
// IMPORTANT (verified live via the redux slice): OVE's <Editor> is
// redux-connected and injects the editor slice's `panelsShown`, which SHADOWS
// any `panelsShown` PROP passed to <Editor> — so the prop is inert. The working
// lever is `updateEditor(store, name, { panelsShown })`, which writes the slice
// directly. Loading a new sequence does NOT reset `panelsShown`, so we re-assert
// this on every load to guarantee each open lands on the Sequence Map tab.
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { EDITOR_NAME } from './constants'

// A fresh array each call — OVE's panelsShown reducer stamps `lastActive` onto
// active tabs, so we never want to share/mutate a frozen module-level object.
const sequenceFirstPanels = () => [
  [
    { id: 'sequence', name: 'Sequence Map', active: true },
    { id: 'circular', name: 'Circular Map', active: false },
    { id: 'rail', name: 'Linear Map', active: false },
    // OVE's own Properties panel, as a fourth tab (2026-07-27). It is a first-class entry in OVE's
    // _panelMap, so this is the whole integration — the real component, no module of ours, nothing
    // to keep in sync. Which TABS it shows is chosen in DocPane via PropertiesProps.
    //
    // Worth having for one reason above the rest: its General tab carries a circular/linear switch
    // on the DOCUMENT. That is the root both issue #74 and issue #66 came from — pDC126f.gb says
    // `linear` in its LOCUS line — and until now the only remedy was a per-tool override in the
    // digest and PCR windows. Here it is corrected at the source and travels into the export.
    { id: 'properties', name: 'Properties', active: false },
  ],
]

/**
 * ONLY the Sequence Map, with no tabs to leave it by — for an EMBEDDED preview (2026-08-27:
 * the live map offers no switch to Circular, Linear or Properties;
 * it is the Sequence View only, with no way to change it).
 *
 * A preview shows one specific thing about one specific stretch. Offering the plasmid's circular map
 * inside it is a second navigation with its own state, in a box the size of a paragraph, and the
 * Properties tab would offer to edit a document that is a temporary slice — a change made there
 * would be written to a copy and lost. `readOnly` is set beside this for the same reason.
 */
export function showSequenceMapOnly(editorName: string): void {
  updateEditor(store, editorName, {
    panelsShown: [[{ id: 'sequence', name: 'Sequence Map', active: true }]],
  })
}

// `editorName` defaults to the single-editor constant; multi-window (BL-01) passes
// each document's own editor name so every doc lands on the Sequence Map tab.
export function showSequenceMapFirst(editorName: string = EDITOR_NAME): void {
  updateEditor(store, editorName, { panelsShown: sequenceFirstPanels() })
}

// NOTE (issue #39 / issue #57): a `reassertPanels` helper used to live here — it deep-cloned panelsShown
// to force OVE to re-render the map-selector tab strip after a Ctrl+C/X/V made it "vanish". It was
// removed in the 2026-07-25 review: DocPane records that this approach FAILED, because the strip
// never unmounted — the pane was being SCROLLED. The durable fix is CSS (`overflow: clip` on the
// reflex element, so no scrollport exists). Do not reintroduce a re-render workaround here.
