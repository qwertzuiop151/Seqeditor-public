// What activating a row of the Tools menu does, for a click on the row AND for Enter in the search field.
//
// One function for both: Enter once picked "the first hit that can act right now" with a stricter test
// than the rows used, so with no construct open it skipped the top row (which a click would queue) and
// ran a lower-ranked module (review finding workspace-bars-and-dialogs-08). The reason string comes from
// `itemUnavailableReason` (barItems.tsx) and is passed in, so this file stays free of the module views.
import type { BarItem, BarItemCtx } from './barItems'

export type ToolsMenuAction = 'run' | 'queue' | null

type ActionItem = Pick<BarItem, 'needs' | 'anySelection'>
type ActionCtx = Pick<BarItemCtx, 'constructId' | 'hasBaseSelection'>

/**
 * 'queue' = no construct is open and the module works on one: it is remembered and asks for the
 * construct (as the start page does). 'run' = it can act now. null = the row is disabled.
 */
export function toolsMenuAction(item: ActionItem, ctx: ActionCtx, reason: string | null): ToolsMenuAction {
  // N1: 'queue' only when no construct is open at all; a module window in front still has its construct to act on.
  const noConstruct = !ctx.constructId
  // A module that takes bases from any window (BLAST) runs on an alignment selection, not queued for a construct.
  if (noConstruct && item.needs.gate !== 'none' && !(item.anySelection && ctx.hasBaseSelection)) return 'queue'
  return reason === null ? 'run' : null
}

/** Enter in the search field acts on the first row a click would act on, the same way a click would. */
export function enterTarget<T extends ActionItem>(
  hits: readonly { item: T }[],
  ctx: ActionCtx,
  reasonOf: (item: T) => string | null,
): { item: T; action: 'run' | 'queue' } | null {
  for (const h of hits) {
    const action = toolsMenuAction(h.item, ctx, reasonOf(h.item))
    if (action) return { item: h.item, action }
  }
  return null
}
