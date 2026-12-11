// The oligos of a FAMILY as the page of the family works with them: the list, the names they would carry outside the window, the clashes of those names with the oligo tables, which of them are new, and where the user
// stands on the way "Number oligos" -> "Add to oligo tables" (oligoStep.ts), with the two actions themselves (oligoListActions.ts) and the copy. The same chain as the Oligos section of one construct (PlanResult.tsx),
// fed with the oligos of ALL members; the window of the construct on screen calls this hook once, so that the page of the family (FamilyPage.tsx) and the page of a construct (whose "Open product" turns blue when
// the family has nothing left to number or write) read ONE state.
import { useMemo } from 'react'
import type { useOligoTables } from '../../io/useOligoTables'
import type { FamilyOutcome } from './cloningFamilyJob'
import { useOwnOligoList } from './OligoListChooser'
import { addNewOligosToList, numberNewOligos, oligosOfFamily } from './oligoListActions'
import { oligoAddBlockedLine, oligoAddButtonCanAct, oligoListButtonsCanAct, oligoStepBlue, oligoStepLine, oligoStepOf } from './oligoStep'
import { nameConflicts, oligosMissingFromList } from './primerNames'

/** One oligo of the family: what the planners called it (`name`), the name it is shown under (the names given, the names of the chosen list), and the members that use it. */
export type FamilyOligoRow = FamilyOutcome['oligos'][number] & { shown: string }

type Tables = ReturnType<typeof useOligoTables>

export function useFamilyOligoActions(tables: Tables, rows: readonly FamilyOligoRow[] | null, productName: string, rename: (sequence: string, name: string) => void) {
  const { fileLists, chosen, chooseList, working, run } = useOwnOligoList(tables, 'Custom cloning')
  // as they are called outside the window: an existing oligo keeps its own name, one the user named keeps the name given, one that still has the planners' number carries the product's name in front
  const named = useMemo(() => oligosOfFamily((rows ?? []).map((o) => ({ name: o.shown, sequence: o.sequence, existing: o.existing })), productName), [rows, productName])
  const conflicts = useMemo(() => nameConflicts(named, tables.merged.oligos), [named, tables.merged.oligos])
  const newOligos = useMemo(() => named.filter((o) => !o.existing), [named])
  const unnamed = (rows ?? []).filter((o) => !o.existing && o.shown === o.name).length
  // the oligos written into the chosen list earlier (or by the last press of Add to oligo tables) are in it, although the family still counts them as new: the list is asked by the bases
  const unwritten = oligosMissingFromList(newOligos, chosen?.parse.oligos).length
  const step = oligoStepOf({ fileLists: fileLists.length, chosen: !!chosen, newOligos: newOligos.length, unnamed, unwritten })
  const line = oligoStepLine(step, { newOligos: newOligos.length, listName: chosen?.name, subject: 'family' })
  const addLine = oligoAddBlockedLine(step, { newOligos: newOligos.length, listName: chosen?.name, subject: 'family' })
  return {
    fileLists,
    chosen,
    chooseList,
    working,
    named,
    conflicts,
    newOligos,
    step,
    line,
    addLine,
    canAct: oligoListButtonsCanAct(step),
    canAdd: oligoAddButtonCanAct(step),
    blue: oligoStepBlue(step),
    // what the two buttons do is in oligoListActions.ts (it runs without a view, so it is tested end to end); here they are only pressed. THE FILE IS THE TRUTH: both read the chosen list's file again first.
    number: () => run(() => numberNewOligos({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos, rename })),
    add: () => run(() => addNewOligosToList({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos })),
    copy: async () => {
      try {
        await navigator.clipboard.writeText(newOligos.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
        window.toastr?.success(`${newOligos.length} ${newOligos.length === 1 ? 'oligo' : 'oligos'} copied.`, 'Custom cloning')
      } catch {
        window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
      }
    },
    copyAll: async () => {
      try {
        await navigator.clipboard.writeText(named.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
        window.toastr?.success(`${named.length} ${named.length === 1 ? 'oligo' : 'oligos'} copied.`, 'Custom cloning')
      } catch {
        window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
      }
    },
  }
}

export type FamilyOligoActions = ReturnType<typeof useFamilyOligoActions>
