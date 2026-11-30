// What the oligo lists of a window amount to, as one answer every window reads (a window answers "what do I do now" in every state, so it has to know the state):
// no list at all, every list switched off, the lists still being read, lists that hold no oligos, or lists that give oligos. Pure, so the windows share it and a test runs it.
import { isOligoSourceActive, type StoredOligoTable } from './oligoTableStore'

/** The oligo lists as a window sees them (a subset of `OligoTablesApi`). */
export interface OligoListsView {
  tables: StoredOligoTable[]
  reading: boolean
  merged: { oligos: readonly unknown[] }
}

export type OligoListsStatus = 'none' | 'off' | 'reading' | 'empty' | 'ready'

/**
 * `none`: no list was ever added (or all were removed). `off`: lists exist and every one is switched off. `ready`: at least one oligo is searched. Otherwise the lists are being
 * read from their files (`reading`: a file list holds no oligos until then) or were read and hold no oligo (`empty`: a header-only file, or no column "Oligo Name" and "Sequence").
 */
export function oligoListsStatus(view: OligoListsView): OligoListsStatus {
  if (!view.tables.length) return 'none'
  if (!view.tables.some(isOligoSourceActive)) return 'off'
  if (view.merged.oligos.length) return 'ready'
  return view.reading ? 'reading' : 'empty'
}

/** The switched-on lists whose file could not be read, each with the reason in words (`readError`); such a list holds no oligos. */
export function unreadableLists(tables: readonly StoredOligoTable[]): { name: string; reason: string }[] {
  return tables.filter((t) => isOligoSourceActive(t) && t.readError).map((t) => ({ name: t.name, reason: t.readError as string }))
}

/**
 * The line a window shows when a list could not be read, or null when every searched list was read. A list that fails is never replaced by an older copy of it, so
 * the search goes on without it, and the line says so while other lists still give oligos.
 */
export function unreadableListsLine(view: OligoListsView): string | null {
  const bad = unreadableLists(view.tables)
  if (!bad.length) return null
  const reasons = bad.map((b) => `${b.name}: ${b.reason}`).join(' ')
  return view.merged.oligos.length ? `${reasons} The search uses the other tables only.` : reasons
}
