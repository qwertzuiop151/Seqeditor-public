// What the two buttons of the Oligos section of Custom cloning DO ("Number oligos", "Add to oligo tables"), without React. They lived inside PlanResult.tsx, where no test could
// run them (the view reaches ove.css) and only the wording of the source was pinned. 12.11.2026: an end-to-end test of this chain was asked for (whether the code is written
// correctly and the right result comes out at the end, because that really matters), and a test of a copy of the logic would have been a test of the copy. So the chain is
// here, the view only calls it and shows the sentence that comes back, and dev/oligo-tables/oligo-numbering-end-to-end-gate.mjs runs exactly these functions on real lists.
//
// THE FILE IS THE TRUTH: both actions read the chosen list's file again before they decide anything from it, and stop with the reason when it cannot be read.
// A list that is OPEN in the running Excel is what that workbook holds, saved or not (12.11.2026): see freshEntry.
import type { Oligo } from '../../io/oligoMatch'
import { mergeOligoTables, type OligoTableParse } from '../../io/oligoTable'
import { isOligoSourceActive, type StoredOligoTable } from '../../io/oligoTableStore'
import { describeOligoWrite, readListFromOpenWorkbook, writeOligosIntoTable, type OligoTableWrite } from '../../io/oligoTableWriteNative'
import type { CloningPlan } from './cloningTypes'
import { namesForNew } from './oligoNumbering'
import { isDefaultPrimerName, nameConflicts } from './primerNames'

/** One sentence for the user and how loud it is. */
export interface ListMessage {
  level: 'success' | 'info' | 'warning'
  text: string
}

export interface PlanOligo extends Oligo {
  /** An oligo of the lab's own tables that the plan uses: it is not numbered and not added. */
  existing: boolean
}

/**
 * The oligos of a plan as they are called outside the window: an existing oligo keeps its own name, one the user named (or numbered) keeps that name, and one that still has
 * the planners' number carries the product's name in front ("Primer 1" alone would say nothing in an oligo table).
 */
export function oligosOfPlan(plan: CloningPlan, productName: string): PlanOligo[] {
  return plan.primers.map((p) => ({ name: p.existing || !isDefaultPrimerName(p.name) ? p.name : `${productName} ${p.name}`, sequence: p.sequence, existing: !!p.existing }))
}

/** The oligos of a FAMILY as they are called outside the window, by the rule of `oligosOfPlan` (one name for each distinct sequence, the name given or the lab's, the product's name in front of a planners' number). */
export function oligosOfFamily(oligos: ReadonlyArray<{ name: string; sequence: string; existing: boolean }>, productName: string): PlanOligo[] {
  return oligos.map((o) => ({ name: o.existing || !isDefaultPrimerName(o.name) ? o.name : `${productName} ${o.name}`, sequence: o.sequence, existing: o.existing }))
}

type OpenReader = (entry: StoredOligoTable) => Promise<OligoTableParse | null | string>

/**
 * The chosen list as it is NOW, and the whole set read with it. Its file is read first; when that file is open in the running Excel, the list is what the open workbook
 * holds, saved or not (12.11.2026: if it is open, the open one): oligos written into the workbook and not saved yet, or typed there by hand, are in the
 * list, so their numbers are taken and "Add to oligo tables", which writes into that workbook, decides on what is in it. When the list is open there and cannot be read from
 * there (a reason comes back), the list is unreadable: the saved file lacks what is unsaved, and it is not taken instead.
 */
async function freshEntry(chosen: StoredOligoTable, refreshFiles: () => Promise<StoredOligoTable[]>, readOpen: OpenReader = readListFromOpenWorkbook): Promise<{ set: StoredOligoTable[]; entry: StoredOligoTable }> {
  const set = await refreshFiles()
  const entry = set.find((t) => !t.folder && t.name === chosen.name) ?? chosen
  const open = entry.folder || entry.readError ? null : await readOpen(entry)
  if (!open) return { set, entry }
  const { readError: _readError, ...rest } = entry
  const now: StoredOligoTable = typeof open === 'string' ? { ...rest, parse: { oligos: [], skipped: 0 }, readError: open } : { ...rest, parse: open }
  return { set: set.map((t) => (t === entry ? now : t)), entry: now }
}

/**
 * "Number oligos": the new oligos get the smallest free numbers of the chosen list, ascending (oligoNumbering.ts). A number is taken when a row of the list has a name with it
 * AND a sequence. An oligo the list already holds (same sequence) keeps its name there, so pressing the button twice names nothing twice. `rename` is called once per new
 * oligo, in their order, with the name it gets.
 */
export async function numberNewOligos(args: {
  chosen: StoredOligoTable
  refreshFiles: () => Promise<StoredOligoTable[]>
  newOligos: ReadonlyArray<{ sequence: string }>
  rename: (sequence: string, name: string) => void
  /** The list as the running Excel has it open, or null; the desktop one unless a test hands in another. */
  readOpen?: OpenReader
}): Promise<ListMessage> {
  const { set, entry } = await freshEntry(args.chosen, args.refreshFiles, args.readOpen)
  if (entry.readError) return { level: 'warning', text: `Nothing numbered. ${entry.name} could not be read: ${entry.readError}` }
  const otherActive = mergeOligoTables(set.filter((t) => t !== entry && isOligoSourceActive(t)).map((t) => t.parse)).oligos
  const result = namesForNew(entry.parse.oligos, args.newOligos, entry.parse.unreadNames, otherActive)
  if (!result) return { level: 'warning', text: `No oligo of ${entry.name} has a name with a number.` }
  const { names, reused } = result
  args.newOligos.forEach((o, i) => args.rename(o.sequence, names[i]))
  const shown = names.length > 4 ? `${names.slice(0, 3).join(', ')} … ${names[names.length - 1]}` : names.join(', ')
  return {
    level: 'success',
    text: `${names.length} oligo${names.length === 1 ? '' : 's'} numbered: ${shown}${reused ? `; ${reused} already in ${otherActive.length ? 'the oligo tables' : entry.name} under ${reused === 1 ? 'that name' : 'these names'}` : ''}.`,
  }
}

/**
 * "Add to oligo tables": the new oligos are written into the chosen list's own file (io/oligoTableWriteNative.ts); the list in the app is then the file as it is now. Nothing
 * is written while an oligo of the plan is named like another oligo (of the plan, or of any active list, with another sequence). There is no copy of the app's own to put them
 * into instead (review of 20.11.2026: the path that did so for a list without a file is gone, and so are such lists, oligoTableStore.ts isAppMadeList).
 */
export async function addNewOligosToList(args: {
  chosen: StoredOligoTable
  refreshFiles: () => Promise<StoredOligoTable[]>
  /** Every oligo of the design (new and existing). No longer read: the name-clash check is made on the new oligos by the names they are written under (`newOligos`); kept for the callers that pass it. */
  primers?: ReadonlyArray<{ name: string; sequence: string; existing?: boolean }>
  newOligos: readonly Oligo[]
  /** The writer; the desktop one unless a test hands in another. */
  write?: (entry: StoredOligoTable, oligos: Oligo[]) => Promise<OligoTableWrite>
  readOpen?: OpenReader
}): Promise<ListMessage> {
  const { set, entry } = await freshEntry(args.chosen, args.refreshFiles, args.readOpen)
  if (entry.readError) return { level: 'warning', text: `Nothing was added. ${entry.name} could not be read: ${entry.readError}` }
  const heldNow = mergeOligoTables(set.filter(isOligoSourceActive).map((t) => t.parse)).oligos
  // judged on the names that are WRITTEN (an oligo that still has the planners' number goes to the list as "<product> Primer 3"), not on the names the window shows
  const clash = nameConflicts(args.newOligos, heldNow)
  const clashing = [...new Set(args.newOligos.filter((p) => clash.has(p.name)).map((p) => p.name))]
  if (clashing.length) return { level: 'warning', text: `Nothing was added: ${clashing.join(', ')} ${clashing.length === 1 ? 'is' : 'are'} named like another oligo.` }
  const oligos = args.newOligos.map(({ name, sequence }) => ({ name, sequence }))
  const res = await (args.write ?? writeOligosIntoTable)(entry, oligos)
  if (res.kind === 'file') await args.refreshFiles()
  return describeOligoWrite(res, entry.name)
}
