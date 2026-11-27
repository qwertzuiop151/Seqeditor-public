// Toolbar + menu configuration for the embedded OVE editor.
//
import { menuCmd, menuItemMatches } from './oveMenu'
//
// ── ONE top bar ─────────────────────────────────────────────────────────────
// The app must read as a SINGLE chrome bar. To get there we:
//   (1) HIDE OVE's toolbar-icon row entirely — `focusedToolList = []` below.
//   (2) Render OVE's native menu bar filtered to the FULL Edit + Tools menus
//       (drop File + Help; View is our own custom <ViewMenu>). See menuFilter.
//
// OVE's default toolList (ToolBar/index.js) was:
//   saveTool, downloadTool, importTool, undoTool, redoTool, cutsiteTool,
//   featureTool, partTool, oligoTool, orfTool, alignmentTool, editTool,
//   findTool, visibilityTool
//
// We now render NONE of them. OVE maps `toolList` → tool items; an empty list
// yields zero items, so the icon row disappears. We must NOT hide `.veToolbar`
// via CSS — OVE renders the MENU BAR (View/Tools/More) INSIDE `.veToolbar`, as a
// sibling of the tools. With OVE's default `displayMenuBarAboveTools`, the tools
// sit in a separate `.veTools-displayMenuBarAboveTools` wrapper; emptying the
// list leaves that wrapper empty, and index.css collapses it via `:empty`.
//
// Every former tool remains reachable without an icon:
//   importTool     → top-bar "Open" button (Quickbar) / drag-drop onto editor
//   featureTool    → right-click "New Feature" (also More > New Annotation)
//   oligoTool      → right-click "New Primer"
//   findTool       → our own <FindPopup> (Ctrl+F / Edit → Find) — see below
//   visibilityTool → View menu (toggle features / primers / translations)
//   undoTool/redoTool → Ctrl+Z / Ctrl+Y        (also More > Undo/Redo)
//   reverse-complement (EDIT-03) → More menu + the top-bar "Copy Rev-Comp" button
//   GenBank/FASTA/plaintext export → the top-bar Export controls (lossless path)
//
// FB-29 (2026-07-16): the toolbar is now EMPTY. The magnifier that used to sit here was
// NOT OVE-native chrome we were stuck with — it was THIS list (`['findTool']`), our own
// config. Emptying it makes the window chrome thinner. Find still works: our <FindPopup>
// (opened by Ctrl+F, intercepted at window-capture in DocPane, or by Edit → Find below)
// drives OVE's search highlighting through the slice (src/editor/findController.ts), so
// OVE's toolbar find bar is no longer needed to render anything.
export const focusedToolList: string[] = []

// FB-29: the Edit → Find menu item that opens our <FindPopup>. OVE's native Edit menu
// carries a bare "find" command whose handler needs the (now-removed) toolbar find bar;
// filterEditMenu swaps it for this item, which just fires a window event the focused
// DocPane listens for. Kept as a module-scope event name so menu + listener agree.
export const OPEN_FIND_EVENT = 'seqeditor:open-find'

// ── Menu prune (menuFilter) ─────────────────────────────────────────────────
// OVE's MenuBar calls getFilteredMenu(menuFilter, menuDef); the default
// top-level menu is [File, Edit, View, Tools, Help]. menuFilter receives the RAW
// menuDef: top items carry `.text`; submenu entries are either bare strings
// (command shortcuts like "importSequence", or the divider "--") or objects with
// a `cmd`/`text`. We keep Edit/Tools/Help untouched and surgically prune File +
// View.
//
// IMPORTANT: defined ONCE at module scope, NOT inlined in JSX — MenuBar warns on
// receiving a fresh function identity on every render (menu CONTENT identity may
// change per call — only the function must be stable).

// A divider in OVE's raw File submenu is the bare string "--".
function isDivider(item: unknown): boolean {
  return item === '--'
}

// After removing items we may leave a doubled or edge divider. Collapse runs of
// consecutive "--" and strip any leading/trailing divider so the File menu never
// shows an empty separator gap.
function tidyDividers(items: any[]): any[] {
  const out: any[] = []
  for (const item of items) {
    if (isDivider(item) && (out.length === 0 || isDivider(out[out.length - 1]))) continue
    out.push(item)
  }
  while (out.length && isDivider(out[out.length - 1])) out.pop()
  return out
}

// BL-07: OVE's own GenBank exporter is lossy (drops /note qualifiers + colors,
// OVE #607). ALL GenBank export must funnel through the authoritative lossless
// path (top-bar "Export GenBank" → jsonToGenbank). We strip this one cmd from
// File > Export Sequence; FASTA / Protein-FASTA / TeselaGen-JSON stay (FASTA
// carries no annotations; JSON is lossless).
const LOSSY_GENBANK_CMD = 'exportSequenceAsGenbank'

// BL-18: remove the read-only / editability toggle ENTIRELY. This is the File >
// (Read Only / Editable) menu item; the toolbar lock (editTool) and the
// status-bar dropdown are handled elsewhere (focusedToolList + StatusBarProps).
const READ_ONLY_TOGGLE_CMD = 'toggleReadOnlyMode'

// BL-07: prune the View menu of sequencing/assembly-only toggles that are
// irrelevant to plasmid editing. Matched by their `cmd`.
// `toggleChromatogram` was removed here for a year and is BACK since 2026-08-16: the reason it went
// ("sequencing-only, irrelevant to plasmid editing") stopped being true the moment .ab1 files could
// be opened. It is OVE's own chromatogram track, fed by the same chromatogramData bio-parsers
// already returns — nothing of ours draws it.
const REMOVED_VIEW_CMDS = new Set([
  'toggleAssemblyPieces', // DNA-assembly workflow only
  'toggleLineageAnnotations', // lineage tracking only
])

function hasCmd(item: any, cmd: string): boolean {
  return menuCmd(item) === cmd
}

export function filterFileMenu(fileTop: any): any {
  if (!Array.isArray(fileTop?.submenu)) return fileTop
  const submenu = fileTop.submenu
    // BL-18: drop the read-only toggle item.
    .filter((item: any) => !hasCmd(item, READ_ONLY_TOGGLE_CMD))
    // BL-07: drop the lossy GenBank entry from the Export Sequence submenu.
    .map((item: any) => {
      if (item?.text !== 'Export Sequence' || !Array.isArray(item.submenu)) return item
      return {
        ...item,
        submenu: item.submenu.filter((sub: any) => !hasCmd(sub, LOSSY_GENBANK_CMD)),
      }
    })
  return { ...fileTop, submenu: tidyDividers(submenu) }
}

export function filterViewMenu(viewTop: any): any {
  if (!Array.isArray(viewTop?.submenu)) return viewTop
  const submenu = viewTop.submenu.filter((item: any) => !menuItemMatches(item, REMOVED_VIEW_CMDS))
  // Tidy dividers like the other filter*Menu helpers (B7: they were inconsistent).
  return { ...viewTop, submenu: tidyDividers(submenu) }
}

// BL-24: OVE's native "Reverse Complement Selection" (cmd `reverseComplementSelection`)
// SILENTLY DROPS every feature that crosses the selected region's boundary — a
// data-loss operation that violates a project rule. We remove it from the Edit menu so
// the lossy path is not reachable; the feature-preserving replacement is offered in
// the selection right-click menu (DocPane → reverseComplementSelectionEdit, which uses
// src/io/revcompSelection.ts). The whole-sequence revcomp (`reverseComplementEntireSequence`)
// and `complementSelection` are LOSSLESS (they never relocate features) and stay.
const REMOVED_EDIT_CMDS = new Set(['reverseComplementSelection'])

function isRemovedEditItem(item: any): boolean {
  return menuItemMatches(item, REMOVED_EDIT_CMDS)
}

// FB-29: OVE's Edit submenu carries the find command as the bare string "find". Its
// native handler focuses the toolbar find bar, which we removed — so swap it for an item
// that opens our own <FindPopup> via a window event. Matches the bare string or a resolved
// { cmd:'find' } object (defensive).
function isNativeFindItem(item: any): boolean {
  return menuCmd(item) === 'find'
}
const CUSTOM_FIND_ITEM = {
  text: 'Find…',
  onClick: () => window.dispatchEvent(new Event(OPEN_FIND_EVENT)),
}

export function filterEditMenu(editTop: any): any {
  if (!Array.isArray(editTop?.submenu)) return editTop
  const submenu = editTop.submenu
    .filter((i: any) => !isRemovedEditItem(i))
    .map((i: any) => (isNativeFindItem(i) ? CUSTOM_FIND_ITEM : i))
  return { ...editTop, submenu: tidyDividers(submenu) }
}

// Audit 2026-07-14: OVE's native Tools menu (kept in full) exposes two items that
// are hazardous / irrelevant on this project's data:
//  - "Remove Duplicates" (Features/Parts/Primers): dedupes by NAME, but legit
//    distinct features here share names (e.g. "PsaI Schnittstelle" repeats) → it
//    would DELETE real annotations. Matched by its `.text`.
//  - `simulateDigestion`: redundant — the author has a separate digestion project.
//  - `simulatePCR`: removed 2026-07-27 (a better script exists). Ours —
//    src/tools/pcr — is verified against a Biopython reference, finds EVERY binding site of a
//    primer, and handles a product that runs across the origin of a circular template. Two answers
//    to one question is what a project rule exists to prevent. The same day, OVE's PCR button was
//    taken out of the Properties → Primers footer; leaving the menu entry would have kept the
//    second tool one click away, which is the half-fix this comment used to describe.
// Kept: openFilterCutsites, restrictionEnzymesManager, openCreateCustomEnzyme,
// autoAnnotate (Auto Annotate only ADDS annotations — non-destructive).
const REMOVED_TOOLS_CMDS = new Set(['simulateDigestion', 'simulatePCR'])
const REMOVED_TOOLS_TEXTS = new Set(['Remove Duplicates'])

function isRemovedToolsItem(item: any): boolean {
  return menuItemMatches(item, REMOVED_TOOLS_CMDS, REMOVED_TOOLS_TEXTS)
}

export function filterToolsMenu(toolsTop: any): any {
  if (!Array.isArray(toolsTop?.submenu)) return toolsTop
  return { ...toolsTop, submenu: tidyDividers(toolsTop.submenu.filter((i: any) => !isRemovedToolsItem(i))) }
}

// Menu scope (author request 2026-07-12): keep OVE's native Edit + Tools menus,
// rendered through OVE's own MenuBar (showMenuBar), so every command dispatches
// through OVE's internal commandMenuEnhancer + withEditorProps — the ONLY reliable
// dispatch path (external re-invocation is per-instance and fragile). The sole
// exception is BL-24: the Edit menu's `reverseComplementSelection` is pruned
// (filterEditMenu) because it drops boundary-crossing features; the feature-
// preserving replacement lives in the selection right-click. File + Help are
// dropped (Quickbar Open/Save cover File); View stays our custom <ViewMenu>
// live-checkbox dropdown, so native View is dropped too.
//
// filterFileMenu / filterViewMenu / filterToolsMenu are retained + unit-tested directly
// below so their pruning logic survives if those menus are ever reinstated.
// FB-6 (2026-07-15): the Tools menu is REMOVED entirely — enzyme management (incl. "Create
// Custom Enzyme") now lives in our own <EnzymePanel>; OVE's PCR/digest sims + auto-annotate
// were unused. Only Edit remains as a native menu.
const KEPT_TOP_MENUS = new Set(['Edit'])

// Bar order: only Edit remains. Anything unexpected sorts after (defensive).
const TOP_MENU_ORDER = ['Edit']
function topMenuRank(text: unknown): number {
  const i = TOP_MENU_ORDER.indexOf(text as string)
  return i === -1 ? TOP_MENU_ORDER.length : i
}

export const menuFilter = (menuDef: any[]) => {
  const kept = menuDef
    .filter((top) => KEPT_TOP_MENUS.has(top?.text))
    // BL-24: prune the lossy reverse-complement-selection command from the Edit menu.
    .map((top) => (top?.text === 'Edit' ? filterEditMenu(top) : top))
  return [...kept].sort((a, b) => topMenuRank(a?.text) - topMenuRank(b?.text))
}
