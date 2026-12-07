// Window events that ring the top bar's bell, for the same reason `OPEN_FIND_EVENT` and
// `OPEN_ENZYMES_HERE_EVENT` exist: the app-wide keyboard listener lives in Workspace, while the
// state these open (the module menu's `open`, the help dialog) belongs to TopBar, which is the one
// place that builds the bar items and their context.
//
// Routing a callback down instead would put a second definition of "the module list" in Workspace,
// and the whole point of barItems.tsx is that there is one.
export const OPEN_TOOLS_MENU_EVENT = 'seqeditor:open-tools-menu'
export const OPEN_HELP_EVENT = 'seqeditor:open-help'
/** The Tools menu row "Display options" opens the panel behind the gear (UI prototype N6: the module search found nothing for
 *  "translate", "ORF" or "settings"). */
export const OPEN_DISPLAY_OPTIONS_EVENT = 'seqeditor:open-display-options'
/** A primer's context menu asks for the PCR specificity check with that primer already in the
 *  reaction (2026-10-11). `detail` = `{ editorName, primer: { name, sequence } }`. The Workspace runs
 *  the tool, because it alone builds a tool's context; the pane only knows which primer was meant. */
export const PCR_WITH_PRIMER_EVENT = 'seqeditor:pcr-with-primer'
/** The right-click menu of a selection, a feature or a part asks for "Find PCR primers" for that range (2026-11-03). `detail` = `{ editorName, region: { start, end } }`;
 *  the Workspace runs the tool, as for the event above. */
export const PCR_PRIMERS_FOR_REGION_EVENT = 'seqeditor:pcr-primers-for-region'
/** The label of that entry of the right-click menus, said once (it stood in two menus). "Find PCR primers" was the name of the module before the PCR module took over the design of new primers too
 *  (2026-11-19); the label names what the entry gives: PCR primers for the range (UI prototype P12, a project rule). */
export const PCR_PRIMERS_MENU_LABEL = 'PCR primers for this region…'
/** The right-click menus of a selection, a feature and a part start a module of the coding sequence on that range (UI prototype P10, a project rule: Codon optimization and Silent mutations were reached
 *  only through the Tools menu, greyed without a selection; a feature right-clicked is the natural place to ask for them). `detail` = `{ editorName, toolId, seed? }`: the pane has selected the range first, and the
 *  Workspace runs the tool the way the top bar does, with `seed` (what the gesture already chose) as the launch context's seed; the menu of a cut site hands Silent mutations its enzyme that way (tools/silent/cutSiteQuickPath.ts). */
export const RUN_TOOL_ON_RANGE_EVENT = 'seqeditor:run-tool-on-range'
/** The modules the right-click menus offer on a range, by tool id; the label ends in an ellipsis because the entry opens a window. */
export const RANGE_TOOL_MENU_ITEMS = [
  { toolId: 'codon-optimize', text: 'Codon optimization…' },
  { toolId: 'silent-mutations', text: 'Silent mutations…' },
  { toolId: 'rna-folding', text: 'RNA folding…' },
] as const
/** The Save button INSIDE a window that is a document of its own (an assembly, a design; ui/SaveWindowButton.tsx) asks the Workspace to save the window in front: the SAME `doSave` as the top bar and Ctrl+S, one save path
 *. The click has made the window the one in front before this runs. */
export const SAVE_ACTIVE_WINDOW_EVENT = 'seqeditor:save-active-window'
