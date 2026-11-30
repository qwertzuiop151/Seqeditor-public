// The modular tool contract. A "tool" reads the focused document, computes a result, and that
// result opens as its own window (DocKind === `resultKind`). Adding a tool = drop a folder under
// `src/tools/<id>/` and register its ToolDef in `registry.ts` — the Workspace stays decoupled
// (it only knows the registry, never an individual tool). Design decision (2026-07-16): every
// integrated project (Digest, Codon, …) is a self-contained module behind this interface.
import type { ReactNode } from 'react'
import type { ModuleNeeds } from './moduleNeeds'

/** One open sequence window (for tools that operate across several, e.g. the digest comparator). */
export interface OpenSequence {
  editorName: string
  title: string
  sequence: string
  circular: boolean
}

/** What a tool receives about the focused document it runs on. */
export interface ToolContext {
  editorName: string
  sequence: string
  circular: boolean
  /** OVE selection range on the focused sequence (0-based inclusive), or null. */
  selection: { start: number; end: number } | null
  docTitle: string
  /** ALL open sequence windows (incl. the focused one) — for multi-sequence tools. */
  openSequences: OpenSequence[]
  /** What the launching gesture already chose, e.g. the primer a right-click was on (the PCR check
   *  started from a primer's context menu, 2026-10-11). Each tool reads only the shape it knows. */
  seed?: unknown
}

/** A produced result → becomes a new tool window titled `title`, carrying `payload`. */
export interface ToolResult {
  title: string
  payload: unknown
}

/** Chaining API handed to a tool's result view (open a result, or apply it back to the source). */
export interface ToolResultApi {
  /** Open `content` as a new editable window (routed by the filename's extension, e.g. .fasta/.gb).
   *  The window has no file behind it, so it starts UNSAVED (issue #167): dot on the pill, a question on close.
   *  `options.enzymes`: names of restriction enzymes the window shows the cut sites of at once (a product of a cloning plan: the enzymes the plan used);
   *  without it a new window shows no cut sites. */
  openFile: (filename: string, content: string, options?: { enzymes?: readonly string[] }) => void
  /** Open an EXISTING file object as a new window. Needed for binary formats (.sbd), where the
   *  text-based openFile above would corrupt the content (issue #46 library search opens folder hits).
   *  `select` (0-based inclusive) pre-selects that range in the opened editor and scrolls to it, so
   *  a search hit lands ON the found element instead of at base 1. `sourceKey` identifies the file
   *  so a construct that is already open is focused + re-selected instead of opened twice. */
  openExistingFile: (file: File, opts?: { select?: { start: number; end: number }; sourceKey?: string }) => void
  /** Substitute bases [start,end] (0-based inclusive) in an editor with `newSeq` of the SAME length
   *  (length-neutral → features/coords preserved). Used by "Replace selection with optimized".
   *
   *  IT CONFIRMS ON ITS OWN — a caller must NOT add a dialog in front of it. It is
   *  also the only layer that knows whether the rewritten bases invalidate primer annotations, so
   *  its wording is the honest one. `label` and `what` only name the calling tool, so the dialog and the toast
   *  do not say "Codon optimize" to someone who ran a different module (issue #81).
   *
   *  `expected` is the bases [start,end] held when the caller made its proposal (case does not count). A tool window works on a
   *  snapshot and is never invalidated when its construct changes, so without it the click wrote the proposal at the stored place
   *  over whatever the construct holds there now (review finding cs1-04). When the construct no longer holds them nothing is written
   *  and the user is told; leaving it out writes unchecked.
   *
   *  Resolves true when the construct was changed, false when nothing was (refused, or the dialog was answered with Cancel). */
  replaceRange: (
    editorName: string,
    start: number,
    end: number,
    newSeq: string,
    opts?: { label?: string; what?: string; expected?: string },
  ) => Promise<boolean>
  /** Select a base range (0-based inclusive) in an OPEN sequence window, scroll to it and raise
   *  that window. Goes through the single selection write path (map/selection.ts), so the caret and
   *  keyboard focus follow — see a project rule. Used by the GC profile chart to turn "GC dips
   *  around 2.1 kb" into those bases actually selected in the editor. */
  selectRange: (editorName: string, start: number, end: number) => void
  /** "Pick from map": hide the caller window, let the user click a primer feature on any of the three
   *  views, and resolve its {name, sequence} (null if cancelled with Esc). Shared route — see
   *  src/map/primerPickMode.ts. Used by the PCR specificity tool to build a reaction set. */
  pickPrimerFromMap: () => Promise<{ name: string; sequence: string } | null>
  /** Open another module's result window (by its `resultKind`) with a ready payload: the custom cloning window hands a PCR of its
   *  plan to the PCR check this way, so the check is the module's own and not a copy of it. */
  openToolResult: (kind: string, payload: unknown, title: string) => void
}

/** A self-contained tool. */
export interface ToolDef {
  id: string
  label: string
  /** The DocKind of the window this tool produces. */
  resultKind: string
  /** Which document kinds this tool can run on (e.g. only 'sequence'). */
  appliesTo: (docKind: string) => boolean
  /**
   * What this tool is FOR, in the user's words (issue #79) — "gel", "mispriming", "GC", "spacer".
   * The Tools menu searches these, so a module is findable by its job and not only by its name; a
   * tool that declares them arrives searchable with nothing else to register.
   */
  keywords?: string[]
  /**
   * What this module acts on, and what must be true to launch it (issue: "welche Bedingungen
   * muesste er erfuellen", 2026-08-31). Required rather than optional: a module whose target is
   * undeclared is exactly the one that reads as randomly greyed out. See `moduleNeeds.ts` for why
   * the two halves are separate fields.
   */
  needs: ModuleNeeds
  /** Default true: the tool needs a focused sequence window. Set false for tools that work on
   *  something else entirely (issue #46 searches FOLDERS) so they can be launched with nothing open. */
  needsDoc?: boolean
  /** Default false: every run opens another result window, which is right for a tool whose result
   *  belongs to ONE document + selection (a digest of this plasmid, a PCR of these primers).
   *  Set true for a tool that is really a single workbench rather than a per-run result — running
   *  it again then raises the window it already has instead of stacking duplicates (issue #59, library
   *  search: its state is the query + the folders, so a second copy is never what the user wants). */
  singleton?: boolean
  /** The size the window opens at, in px, when the default (90 % of the canvas up to 1120 x 840) is too small for what it holds (two columns of tables). Clamped to the canvas. */
  preferredSize?: { width: number; height: number }
  /** Run on the focused doc; may open its own options dialog. Returns null to produce no window. */
  run: (ctx: ToolContext) => Promise<ToolResult | null>
  /** Render the result window's contents from a stored payload. */
  renderResult: (payload: unknown, api: ToolResultApi) => ReactNode
}
