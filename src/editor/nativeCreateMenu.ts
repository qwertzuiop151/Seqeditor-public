// OVE's own "Create ▸ New Primer" is taken out of every right-click menu (2026-09-27).
//
// It duplicated our "Create Forward/Reverse Primer" (top of the selection menu, `primerActions.ts`)
// and did it worse: OVE's route writes a `primer_bind` with no direction colour, ours a `PCR_primer`
// stamped green/red (issue #35) and named in the same step. Two routes to one annotation that
// produce two different annotations is the drift a project rule is about.
//
// OVE puts the entry in a "Create" submenu that it names only by COMMAND — the string
// "createMenuHolder" in the background menu, `{ cmd: "createMenuHolder" }` in the selection and
// search-hit menus — and resolves the submenu from its command table at render time. There is no
// switch for one entry, so the holder is replaced by an explicit submenu: OVE's own list
// (`createMenuHolder.submenu` in the bundle) minus `newPrimer`. The other create commands keep
// OVE's handlers, isHidden and isDisabled, because they are still passed by command name.
// `newPrimer` has no hotkey, so nothing else can reach it (compare removedHotkeys.ts).

/** OVE 0.8.42 `createMenuHolder.submenu`, without `newPrimer`. */
export const CREATE_SUBMENU_WITHOUT_NEW_PRIMER = [
  'newFeature',
  'newPart',
  'newTranslation',
  'newReverseTranslation',
  'createNewFromSubsequence',
] as const

function isCreateHolder(item: unknown): boolean {
  if (item === 'createMenuHolder') return true
  return typeof item === 'object' && item !== null && (item as { cmd?: unknown }).cmd === 'createMenuHolder'
}

/**
 * The menu with OVE's "Create" holder swapped for the same submenu minus "New Primer". Everything
 * else passes through untouched, including OVE's private `_event` property on the array.
 */
export function withoutNativeNewPrimer<T>(items: T[]): T[] {
  const out = items.map((it) =>
    isCreateHolder(it) ? ({ text: 'Create', submenu: [...CREATE_SUBMENU_WITHOUT_NEW_PRIMER] } as unknown as T) : it,
  )
  const ev = (items as unknown as { _event?: unknown })._event
  if (ev !== undefined) (out as unknown as { _event?: unknown })._event = ev
  return out
}
