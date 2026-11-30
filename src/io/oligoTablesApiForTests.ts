// A stand-in for the oligo lists a window is handed (`OligoTablesApi`), for the tests that draw a window or a piece of one without the hook: lists and flags are given, every action
// is a no-op that records its call. Not shipped code: only tests import it.
import type { OligoTablesApi } from './useOligoTables'
import type { StoredOligoTable } from './oligoTableStore'

/** A list as the hook holds it after a read: `n` oligos with made-up names and bases (the test is about the window, not the bases). */
export function listOf(name: string, n: number, over: Partial<StoredOligoTable> = {}): StoredOligoTable {
  const oligos = Array.from({ length: n }, (_, i) => ({ name: `o${name}${i + 1}`, sequence: 'ACGTACGTACGTACGTACGT' }))
  return { name, path: `C:\\lists\\${name}`, active: true, parse: { oligos, skipped: 0 }, ...over }
}

/** The set of lists as `useOligoTables` returns it: `merged` is the oligos of the switched-on lists, `calls` the actions that were pressed, in order. */
export function oligoTablesApi(tables: StoredOligoTable[] = [], over: Partial<OligoTablesApi> = {}): OligoTablesApi & { calls: string[] } {
  const calls: string[] = []
  const oligos = tables.filter((t) => t.active !== false).flatMap((t) => t.parse.oligos)
  return {
    tables,
    busy: false,
    reading: false,
    merged: { oligos, skipped: 0 },
    addFiles: async () => void calls.push('addFiles'),
    addFolder: async () => void calls.push('addFolder'),
    rescan: async () => void calls.push('rescan'),
    refreshFiles: async () => tables,
    removeTable: () => void calls.push('removeTable'),
    toggleTable: () => void calls.push('toggleTable'),
    clear: () => void calls.push('clear'),
    ...over,
    calls,
  }
}
