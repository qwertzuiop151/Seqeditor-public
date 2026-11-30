// The body of the Suggested view while no oligo is searched. The view used to render NOTHING here, with "Oligo lists: none" as a header button as the only sign.
// No list at all: what the view does with a list and the way to add one, in the place where the pairs will appear (the blue button is the next required step), and the view that needs no
// list as the other way. Lists that are being read, switched off or empty each say so in one line. A file of its own: the view that uses it reaches the OVE store, which the node tests cannot load.
import type { OligoTablesApi } from '../../io/useOligoTables'
import { oligoListsStatus } from '../../io/oligoListsState'
import OligoListsStart from '../../workspace/OligoListsStart'
import { stepButton } from '../../ui/nextStep'
import { toolMuted } from '../toolWindowStyles'

export default function SuggestedWithoutOligos({ tables, onDesign }: { tables: OligoTablesApi; onDesign: () => void }) {
  const status = oligoListsStatus(tables)
  if (status === 'none')
    return (
      <OligoListsStart api={tables} what="Searches the oligo tables for primer pairs that amplify the selected region.">
        <button type="button" className={stepButton(false, false)} onClick={onDesign}>
          Design primers for this region
        </button>
      </OligoListsStart>
    )
  if (status === 'reading') return <div style={toolMuted}>Reading the oligo tables from their files.</div>
  if (status === 'off') return <div style={{ fontSize: 13 }}>All oligo tables are switched off. Switch on a table in the Oligo tables menu.</div>
  return <div style={{ fontSize: 13 }}>The oligo tables contain no oligos. Required columns: Oligo Name, Sequence.</div>
}
