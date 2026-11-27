// The oligo list the user works in, and the way the buttons of a window act on it: shared by the Oligos section of Custom cloning (PlanResult) and the Design part
// of the PCR window (pcr/RegionDesignView). Until 2026-11-20 this lived inside PlanResult.tsx (issue #208 needs the same chain in a second window, a project rule).
//
// The list is CHOSEN from the loaded ones, as pills, not a native select; the choice is remembered by name. New oligos are numbered after it and
// added to it (03.11.2026: an oligo list has to be chosen, one's own, because several are loaded). With a single list loaded that list is the one.
// What the buttons DO is oligoListActions.ts; here the list is chosen and the sentence that comes back is shown.
import { useState } from 'react'
import type { useOligoTables } from '../../io/useOligoTables'
import { readString, writeString } from '../../util/localStore'
import OligoListsButton from '../../workspace/OligoListsButton'
import { toolMuted } from '../toolWindowStyles'
import type { ListMessage } from './oligoListActions'

const OWN_LIST_KEY = 'seqeditor.customCloning.ownOligoList.v1'

type Tables = ReturnType<typeof useOligoTables>

/** The chosen list, and `run`: an action on it, started only with a list chosen, its sentence shown as a message of the window `toastTitle`. */
export function useOwnOligoList(tables: Tables, toastTitle: string) {
  const [ownList, setOwnList] = useState(() => readString(OWN_LIST_KEY, ''))
  // File lists only: a folder entry is several tables merged, which is not a list one adds a row to
  const fileLists = tables.tables.filter((t) => !t.folder)
  const chosen = fileLists.find((t) => t.name === ownList) ?? (fileLists.length === 1 ? fileLists[0] : undefined)
  const chooseList = (listName: string) => {
    writeString(OWN_LIST_KEY, listName)
    setOwnList(listName)
  }
  const [working, setWorking] = useState(false)
  const say = (m: ListMessage) => window.toastr?.[m.level]?.(m.text, toastTitle)
  const run = async (action: () => Promise<ListMessage>) => {
    if (!chosen) {
      window.toastr?.warning('Choose the oligo list first.', toastTitle)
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
 */
export default function OligoListChooser({
  tables,
  fileLists,
  chosen,
  chooseList,
  standalone,
}: {
  tables: Tables
  fileLists: Tables['tables']
  chosen: Tables['tables'][number] | undefined
  chooseList: (name: string) => void
  standalone: boolean
}) {
  if (fileLists.length === 0) return standalone ? <OligoListsButton api={tables} /> : null
  return (
    <div role="radiogroup" aria-label="Oligo list" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
      <span style={toolMuted}>Oligo list</span>
      {fileLists.map((t) => {
        const on = chosen?.name === t.name
        return (
          <button
            key={t.name}
            type="button"
            role="radio"
            aria-checked={on}
            className={`bp3-button bp3-small${on ? ' bp3-intent-primary' : ''}`}
            title={`${t.name}: the free numbers come from this list and the oligos are added to it`}
            onClick={() => chooseList(t.name)}
          >
            {t.name}
          </button>
        )
      })}
      {standalone && <OligoListsButton api={tables} style={{ marginLeft: 8 }} />}
    </div>
  )
}
