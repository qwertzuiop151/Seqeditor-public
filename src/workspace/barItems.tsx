// The top bar's item registry — ONE list the bar and the library menu both read.
//
// Before this, every feature added its own button straight into Workspace's JSX, so the bar grew
// with each module and there was no single place that knew what "everything the bar can show" is.
// A tool now appears automatically (it comes from TOOL_REGISTRY).
//
// EVERY ITEM IS A MODULE (2026-11-19: pinning was not intuitive): listed in the
// Tools menu and pinned to the bar or not, so "pin" means one thing. Enzymes is one of them, with no
// special place (it is a module like every other module and gets no special
// treatment; for one local build it was fixed in the bar). View, Translation and Font size
// were items of this list too and are the display options behind the gear now (DisplayOptions.tsx:
// they had "not earned the room" in the bar). Undo, Redo and Help left as well: they have their
// keys, and Help has the question mark in the bar.
//
// Sequence-dependent items are rendered DISABLED rather than removed when no sequence window is
// focused — the bar must not change height or reflow when focus moves (that shift used to push the
// canvas down and swallow the first map click).
import type { ReactNode } from 'react'
import { TOOL_REGISTRY, toolsForDoc } from '../tools/registry'
import { moduleUnavailableReason, type ModuleNeeds } from '../tools/moduleNeeds'
import type { ToolDef } from '../tools/toolTypes'
import { OPEN_ENZYMES_HERE_EVENT } from '../enzymes/enzymeEvents'
import { OPEN_FIND_EVENT } from '../editor/toolbar'
import { OPEN_DISPLAY_OPTIONS_EVENT } from './topBarEvents'
import { moduleInfoOf, type ModuleInfo } from './moduleCatalog'

/** The modules that assemble plasmids; they carry the plasmid icon (`app-icon-plasmid`, issue #183). */
const CLONING_TOOL_IDS = new Set(['golden-gate', 'custom-cloning'])

export interface BarItemCtx {
  focusedId: string | null
  focusedKind: string | null
  focusedTitle: string
  /** The construct a module of the bar acts on: the front window when it is one, else the construct the front module window was
   *  started on, else the construct used last (constructForModules.ts, UI prototype N1). Null = no construct is open. */
  constructId: string | null
  /** Run an action that needs the construct window in front (a dialog or popup of that window): brings `constructId` to the front
   *  first when another window is in front (UI prototype N1). */
  withConstruct: (fn: () => void) => void
  /** Ask for a construct: the Quick-open field of the bar takes the caret, or the file picker opens (UI prototype N6). */
  openConstruct: () => void
  runTool: (t: ToolDef) => void
  openEnzymes: () => void
  openAnnotatePrimers: () => void
  /** A blank design window — the Designer is a module too (it was missing from the Tools menu). */
  newDesign: () => void
  /** Remember a module that needs a construct and start it on the one opened next (the start page's rule). */
  queueItem: (item: BarItem) => void
  /** The focused sequence window has a RANGE selected — see getSelectionRange. */
  hasSelection: boolean
  /** The focused window holds selected BASES of any kind: a sequence range, or a block in an alignment
   *  window (align/alignSelectionRegistry.ts). Only modules marked `anySelection` read it. */
  hasBaseSelection: boolean
  /** BLAST the focused window's selected bases, whatever kind of window it is. */
  blastSelection: () => void
}

export interface BarItem {
  id: string
  label: string
  title: string
  /** Blueprint icon class, e.g. 'bp3-icon-eye-open'. */
  icon: string
  /**
   * What this module acts on, and what must be true before it can run. Replaces the old
   * `needsSequence` boolean, which could say only "a sequence window" and could not say WHY a row
   * was grey or WHAT the module was for (2026-08-31). The gate here is the ONE thing that
   * decides the disabled state; `moduleNeeds.ts` turns it into the sentence shown on the row.
   */
  needs: ModuleNeeds
  /** Acts on selected bases from ANY window (a sequence range or an alignment block), not only a
   *  sequence window's range. BLAST is one: a stretch of bases is all it needs. */
  anySelection?: boolean
  /** The catalogue record (moduleCatalog.ts): what it does and its group. */
  info?: ModuleInfo
  /**
   * What this module is FOR, in the words a user would reach for (issue #79). A module is looked up
   * by its job far more often than by its name — "gel", "band", "mispriming", "Tm" — and none of
   * those appear in a label. The search shows which keyword matched, so a hit explains itself.
   */
  keywords?: string[]
  /**
   * The inline trigger. `enabled` false → render a dead-but-present control, and `reason` is why:
   * it goes into the tooltip, because a greyed-out button in the bar has nowhere else to say it.
   */
  render: (ctx: BarItemCtx, enabled: boolean, reason?: string | null) => ReactNode
}

/** A plain launcher button, used for most items. */
function launcher(
  id: string,
  label: string,
  icon: string,
  title: string,
  needs: ModuleNeeds,
  onClick: (ctx: BarItemCtx) => void,
  keywords: string[] = [],
): BarItem {
  const info = moduleInfoOf(id)
  // The tooltip leads with WHAT THE MODULE DOES (the catalogue sentence), then what it acts on.
  const tip = info?.what ?? title
  return {
    id,
    label,
    title,
    icon,
    needs,
    info,
    keywords,
    render: (ctx, enabled, reason) => (
      <button
        type="button"
        className={`bp3-button bp3-minimal ${icon}`}
        title={enabled ? (info ? `${tip} Input: ${needs.target}.` : tip) : `${tip}${info ? ' ' : ': '}${reason ?? 'Not available'}${info ? '.' : ''}`}
        disabled={!enabled}
        onClick={() => onClick(ctx)}
      >
        {label}
      </button>
    ),
  }
}

/**
 * Every item the bar can show, in default order. Tools come from the registry, so a new module is
 * pinnable the moment it is registered — nothing here to edit.
 */
export function buildBarItems(): BarItem[] {
  const items: BarItem[] = [
    {
      ...launcher(
        'blast',
        'BLAST',
        'bp3-icon-globe-network',
        'BLAST the selection at NCBI (opens in the browser)',
        { target: 'a selection', gate: 'selection' },
        (c) => c.blastSelection(),
        ['homology', 'identify', 'NCBI', 'what is this sequence'],
      ),
      anySelection: true,
    },
    launcher(
      'enzymes',
      'Enzymes',
      'bp3-icon-cut',
      'Select the enzymes whose cut sites are shown',
      { target: 'the cut sites drawn on the maps', gate: 'construct' },
      (c) => c.openEnzymes(),
      ['restriction', 'cut sites', 'recognition site', 'isoschizomer', 'methylation'],
    ),
    // UI prototype F1 (28.11.2026): Find was reachable only by Ctrl+F, and the Tools menu group "Find" listed BLAST,
    // Enzymes cutting here and Search library but not Find itself. The focused DocPane owns the popup, so this rings
    // the same bell as the window's own Find button and Ctrl+F (OPEN_FIND_EVENT).
    launcher(
      'find',
      'Find in construct',
      'bp3-icon-search',
      'Find a sequence, a feature name or a note in the active construct (Ctrl+F)',
      { target: 'the active construct', gate: 'construct' },
      (c) => c.withConstruct(() => window.dispatchEvent(new Event(OPEN_FIND_EVENT))),
      ['search', 'motif', 'feature name', 'locate', 'Ctrl+F', 'where is'],
    ),
    // UI prototype N6 (28.11.2026): the module search knew only modules, so "translate", "ORF", "settings" or "open" found nothing.
    // Two rows for what is not a module but is looked for in the same place; each opens the one existing way (the gear's panel, the
    // Quick-open field), never a second one.
    launcher(
      'display-options',
      'Display options',
      'bp3-icon-cog',
      'Show or hide annotation tracks, translations and ORFs, and set the letter size',
      { target: 'the active construct', gate: 'construct' },
      (c) => c.withConstruct(() => window.dispatchEvent(new Event(OPEN_DISPLAY_OPTIONS_EVENT))),
      ['settings', 'view', 'translate', 'translation', 'reading frame', 'ORF', 'font size', 'letter size', 'tracks', 'show features', 'show primers', 'DNA colors'],
    ),
    launcher(
      'open-construct',
      'Open a construct',
      'bp3-icon-document-open',
      'Open a construct from the plasmid folder by name, or any sequence file',
      { target: 'none', gate: 'none' },
      (c) => c.openConstruct(),
      ['open', 'file', 'plasmid', 'load', 'GenBank', '.sbd', 'quick open'],
    ),
    // issue #118 — a module, not just a right-click item. The focused DocPane owns the dialog and
    // the selection, so this only rings the bell; see OPEN_ENZYMES_HERE_EVENT.
    launcher(
      'enzymes-here',
      'Enzymes cutting here',
      'bp3-icon-cut',
      'List the enzymes that cut within the selection',
      { target: 'a selection', gate: 'selection' },
      () => window.dispatchEvent(new Event(OPEN_ENZYMES_HERE_EVENT)),
      ['restriction', 'cut sites', 'in selection', 'unique cutter', 'which enzymes cut', 'digest here'],
    ),
    launcher(
      'annotate-primers',
      'Annotate primers',
      'bp3-icon-flow-linear',
      'Annotate primers from an oligo table (.xlsx, .csv)',
      { target: 'a construct or a selected region', gate: 'construct' },
      (c) => c.openAnnotatePrimers(),
      ['oligo', 'oligo table', 'oligo list', 'excel', 'xlsx', 'csv', 'primer list', 'label primers', 'binding', 'blast primers', 'where primers bind'],
    ),
    // The Designer was reachable only from File ▸ New design and the start screen, so the module
    // search could not find it (UX review 09.10.2026, S4-12).
    launcher(
      'design',
      'Designer',
      'bp3-icon-layout-grid',
      'Sketch a construct as named blocks',
      { target: 'none', gate: 'none' },
      (c) => c.newDesign(),
      // 'schematic', 'cassette', 'draw': the words the Designer review (29.11.2026, finding 8) searched for in vain
      ['design', 'blocks', 'sketch', 'plan', 'draft', 'schematic', 'cassette', 'draw'],
    ),
  ]

  // Registry-driven: launcher tools that need no document (library search) and the per-sequence
  // tools, each as an ordinary pinnable item.
  for (const t of TOOL_REGISTRY) {
    const needsSequence = t.needsDoc !== false
    if (needsSequence && !toolsForDoc('sequence').includes(t)) continue
    items.push(
      launcher(
        `tool:${t.id}`,
        t.label,
        // Only the library search gets the search icon and sentence. Every tool that needs no
        // document used to, so "Random sequence" was described as a library search (UX review
        // 09.10.2026).
        // The cloning modules carry a plasmid (issue #183); the crossed arrows belong to Random sequence.
        t.id === 'library-search'
          ? 'bp3-icon-search-template'
          : CLONING_TOOL_IDS.has(t.id)
            ? 'app-icon-plasmid'
            : needsSequence
              ? 'bp3-icon-derive-column'
              : 'bp3-icon-random',
        t.id === 'library-search' ? 'Search all constructs in the selected folders' : t.label,
        // The tool's OWN declaration travels with it, exactly as its keywords do: a module states
        // what it acts on once, in its ToolDef, and the bar and the menu read it from there.
        t.needs,
        (c) => c.runTool(t),
        // A tool declares its own vocabulary in its ToolDef, so a new module arrives searchable with
        // nothing to edit here — the same contract that already makes it appear and be pinnable.
        t.keywords,
      ),
    )
  }

  return items
}

/**
 * Why this item cannot act right now, as a sentence, or null when it can. The single source for
 * both the greyed-out state and the text that explains it — two hand-kept expressions of one
 * condition is how a row comes to be grey for a reason nobody states.
 */
export function itemUnavailableReason(item: BarItem, ctx: BarItemCtx): string | null {
  if (item.anySelection && item.needs.gate === 'selection') {
    if (ctx.hasBaseSelection) return null
    return ctx.focusedId ? 'Select a region first' : 'Open a construct first'
  }
  return moduleUnavailableReason(item.needs.gate, {
    // N1: a construct is "there" when one is open for the module to act on, not only when it is the front window.
    hasConstruct: !!ctx.constructId,
    hasSelection: !!ctx.hasSelection,
  })
}

/** Whether an item can act right now (used for both the inline control and the menu entry). */
export function itemEnabled(item: BarItem, ctx: BarItemCtx): boolean {
  return itemUnavailableReason(item, ctx) === null
}

/**
 * Fire an item's action. Shared by the Tools menu and the start screen (which queues a tool until a
 * construct is open, then fires it through this).
 */
export function runItem(item: BarItem, ctx: BarItemCtx): void {
  const node = item.render(ctx, true)
  const props = (node as { props?: { onClick?: () => void } } | null)?.props
  if (props && typeof props.onClick === 'function') props.onClick()
}
