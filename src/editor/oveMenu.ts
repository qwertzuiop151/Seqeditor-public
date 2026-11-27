// Shared shape accessors for OVE menu items (audit B7). OVE renders a menu entry as EITHER
// a bare command-name STRING (e.g. 'find', 'deleteFeature', or the divider '--') OR an object
// { cmd?, text?, submenu?, onClick? }. Several places (toolbar prune filters, DocPane's
// right-click delete-confirm + revcomp strip) each re-derived "is this the X command?" from
// that dual shape. These are the shared ACCESSORS — the matching POLICY (which cmds/texts, any
// regex, whether to recurse) stays at each call site, so the destructive-delete guard etc.
// keep their exact behaviour.
export interface OveMenuItem {
  cmd?: string
  text?: string
  submenu?: unknown[]
  onClick?: (...args: unknown[]) => void
}

/** The command name of a menu item: the bare string itself, or its `.cmd` (else undefined). */
export function menuCmd(item: unknown): string | undefined {
  if (typeof item === 'string') return item
  if (item && typeof item === 'object') return (item as OveMenuItem).cmd
  return undefined
}

/** The display text of an (object) menu item, if any. */
export function menuText(item: unknown): string | undefined {
  if (item && typeof item === 'object') return (item as OveMenuItem).text
  return undefined
}

/** True when the item's command (bare-string or `.cmd`) is in `cmds`, OR its text is in `texts`. */
export function menuItemMatches(item: unknown, cmds?: ReadonlySet<string>, texts?: ReadonlySet<string>): boolean {
  const c = menuCmd(item)
  if (c !== undefined && cmds?.has(c)) return true
  const t = menuText(item)
  if (t !== undefined && texts?.has(t)) return true
  return false
}
