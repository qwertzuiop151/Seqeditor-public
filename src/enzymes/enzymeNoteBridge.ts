// One-way bridge that lets the OVE bundle annotate an enzyme name with something only WE know.
//
// Issue #70 asks for the lab's kit number ("DraI: 593") in the little window that pops up when you
// double-click a cut site on the map. That window is OVE's own `AdditionalCutsiteInfoDialog` — not
// ours — so the number has to reach code inside the bundle.
//
// The alternative was to intercept `cutsiteDoubleClicked` and open a dialog of our own. That is
// exactly the rebuild a project rule forbids: a copy that drifts from the original, knows less, and
// leaves the app showing the same thing two different ways.
//
// So the OVE patch calls a GLOBAL if one is installed, and this installs it. The bundle stays free
// of any knowledge of our modules (a patch that imported from src/ would be a maintenance trap),
// and when the global is absent — plain OVE, tests, a future unpatched bundle — the dialog simply
// renders as it always did.

import { labStockNumber } from './labStockCatalog'
import { displayEnzymeName } from './enzymeDisplayName'

declare global {
  interface Window {
    /** Set by installEnzymeNoteBridge; read by the patched OVE cut-site dialog. */
    __seqEditorEnzymeNote?: (enzymeName: string) => string
  }
}

/**
 * The short note to show beside an enzyme's name, or '' when we have nothing to add. Empty for an
 * enzyme the lab does not stock — the absence is informative in itself.
 *
 * For an enzyme that is NOT itself on the sheet the note also names the tube: "FastDigest #505
 * (BamHI)". Since 2026-07-29 the maps print the name the user ticked and never substitute the kit's
 * (issue #82), so this is where "which bottle do I take out of the freezer for AccEBI" gets answered
 * — the dialog is the one place already showing the number.
 */
export function enzymeNote(enzymeName: string | undefined): string {
  if (!enzymeName) return ''
  const own = labStockNumber(enzymeName)
  if (own !== undefined) return `FastDigest #${own}`
  // Not on the sheet under this name: fall back to the tube it is interchangeable with, and SAY
  // which one, because the name on that tube is no longer visible anywhere on the map.
  const tube = displayEnzymeName(enzymeName)
  const nr = labStockNumber(tube)
  return nr === undefined ? '' : `FastDigest #${nr} (${tube})`
}

// REMOVED 2026-07-29, an hour after it was added: `enzymeKitBadge`, which put "#580" on the entries
// of the cut-site dialog's "Aliases" row. The tube number does not belong in the alias row. The
// report (the name is only listed among the isoschizomers, one of many) DESCRIBED where the name was
// buried — it was not a request to annotate that list. The tube belongs beside the ticked enzyme,
// i.e. in the dialog TITLE, which is what `enzymeNote` above does. The OVE patch hunk went with it.
// A user describing the current state is not specifying the fix.

export function installEnzymeNoteBridge(): void {
  if (typeof window === 'undefined') return
  window.__seqEditorEnzymeNote = enzymeNote
}
