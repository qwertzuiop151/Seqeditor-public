// Window events that ring the top bar's bell, for the same reason `OPEN_FIND_EVENT` and
// `OPEN_ENZYMES_HERE_EVENT` exist: the app-wide keyboard listener lives in Workspace, while the
// state these open (the module menu's `open`, the help dialog) belongs to TopBar, which is the one
// place that builds the bar items and their context.
//
// Routing a callback down instead would put a second definition of "the module list" in Workspace,
// and the whole point of barItems.tsx is that there is one.
export const OPEN_TOOLS_MENU_EVENT = 'seqeditor:open-tools-menu'
export const OPEN_HELP_EVENT = 'seqeditor:open-help'
/** A primer's context menu asks for the PCR specificity check with that primer already in the
 *  reaction (2026-10-11). `detail` = `{ editorName, primer: { name, sequence } }`. The Workspace runs
 *  the tool, because it alone builds a tool's context; the pane only knows which primer was meant. */
export const PCR_WITH_PRIMER_EVENT = 'seqeditor:pcr-with-primer'
/** The right-click menu of a selection, a feature or a part asks for "Find PCR primers" for that range (2026-11-03). `detail` = `{ editorName, region: { start, end } }`;
 *  the Workspace runs the tool, as for the event above. */
export const PCR_PRIMERS_FOR_REGION_EVENT = 'seqeditor:pcr-primers-for-region'
