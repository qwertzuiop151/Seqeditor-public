// The oligo list the user works in, and the way the buttons of a window act on it: shared by the Oligos section of Custom cloning (PlanResult) and the Design part
// of the PCR window (pcr/RegionDesignView). Until 2026-11-20 this lived inside PlanResult.tsx (issue #208 needs the same chain in a second window, a project rule).
//
// The list is CHOSEN from the loaded ones, as pills, not a native select; the choice is remembered by name. New oligos are numbered after it and
// added to it (03.11.2026: an oligo list has to be chosen, one's own, because several are loaded). With a single list loaded that list is the one.
// The chosen list also gives the names of the oligos it holds (primerNames.ts), so the choice is ONE value that every window reads from its store (`useChosenOligoList`): a choice made in one
// window re-labels the oligos in the other at once, and no window keeps a copy that could differ.
// What the buttons DO is oligoListActions.ts; here the list is chosen and the sentence that comes back is shown.
import { useState, useSyncExternalStore } from 'react'
import type { useOligoTables } from '../../io/useOligoTables'
import { storedKey } from '../../util/storedKey'
import OligoListsButton from '../../workspace/OligoListsButton'
import { OligoTableAddButtons } from '../../workspace/OligoTablePicker'
import { segmentButtonClass } from '../../ui/segmentButton'
import { toolMuted } from '../toolWindowStyles'
import type { ListMessage } from './oligoListActions'
import type { OligoStep } from './oligoStep'

const OWN_LIST_KEY = 'seqeditor.customCloning.ownOligoList.v1'
const ownListStore = storedKey(OWN_LIST_KEY)

type Tables = ReturnType<typeof useOligoTables>

/** The chosen list: the one the user picked (read from its store at every change of it), or the one loaded list. Nothing is chosen where several are loaded and none was picked. */
export function useChosenOligoList(tables: Tables) {
  const ownList = useSyncExternalStore(ownListStore.subscribe, ownListStore.read, ownListStore.read)
  // File lists only: a folder entry is several tables merged, which is not a list one adds a row to
  const fileLists = tables.tables.filter((t) => !t.folder)
  const chosen = fileLists.find((t) => t.name === ownList) ?? (fileLists.length === 1 ? fileLists[0] : undefined)
  return { fileLists, chosen, chooseList: ownListStore.write }
}

/** The chosen list, and `run`: an action on it, started only with a list chosen, its sentence shown as a message of the window `toastTitle`. */
export function useOwnOligoList(tables: Tables, toastTitle: string) {
  const { fileLists, chosen, chooseList } = useChosenOligoList(tables)
  const [working, setWorking] = useState(false)
  const say = (m: ListMessage) => window.toastr?.[m.level]?.(m.text, toastTitle)
  const run = async (action: () => Promise<ListMessage>) => {
    if (!chosen) {
      window.toastr?.warning('Choose the oligo table first.', toastTitle)
      return
    }
    setWorking(true)
    try {
      say(await action())
    } finally {
      setWorking(false)
    }
  }
  return { fileLists, chosen, chooseList, working, run }
}

/**
 * The pills. `standalone`: the window has no oligo-table bar of its own, so the lists are managed from here too (03.11.2026: no oligo list
 * could be added) through the one button every window uses (OligoListsButton, 20.11.2026). Without it the window's own button does that.
 * `step` and `line` (oligoStep.ts): what is missing before the oligos can be numbered and added, and why they cannot be when nothing is left, is said on the screen beside the pills, as a line,
 * and where there is no list file the way to add one is here (UI prototype P5, a project rule: the answer used to be an orange message that vanished, after a click).
 */
export default function OligoListChooser({
  tables,
  fileLists,
  chosen,
  chooseList,
  standalone,
  step,
  line,
}: {
  tables: Tables
  fileLists: Tables['tables']
  chosen: Tables['tables'][number] | undefined
  chooseList: (name: string) => void
  standalone: boolean
  step: OligoStep
  /** The sentence of the step (`oligoStepLine`), or null while the buttons can act. */
  line: string | null
}) {
  if (fileLists.length === 0 && step === 'add-list')
    return (
      <div role="group" aria-label="Oligo table" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        <span style={toolMuted}>Oligo table</span>
        <span style={{ fontSize: 12 }}>{line}</span>
        <OligoTableAddButtons api={tables} primary compact />
      </div>
    )
  if (fileLists.length === 0) return standalone ? <OligoListsButton api={tables} /> : null
  return (
    <div role="radiogroup" aria-label="Oligo table" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
      <span style={toolMuted}>Oligo table</span>
      {fileLists.map((t) => {
        const on = chosen?.name === t.name
        return (
          <button
            key={t.name}
            type="button"
            role="radio"
            aria-checked={on}
            className={segmentButtonClass(on)}
            title={`${t.name}: the free numbers come from this table and the oligos are added to it`}
            onClick={() => chooseList(t.name)}
          >
            {t.name}
          </button>
        )
      })}
      {line && <span style={{ fontSize: 12, marginLeft: 4 }}>{line}</span>}
      {standalone && <OligoListsButton api={tables} style={{ marginLeft: 8 }} />}
    </div>
  )
}
