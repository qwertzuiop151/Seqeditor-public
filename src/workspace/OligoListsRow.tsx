// The oligo lists as a row of the start screen (UI prototype, 28.11.2026), laid out like the "Folder" row under the name field: the label, one chip per list (name, oligo count, ×) and
// the data-link button that adds one more. The lists themselves are managed where they are used (the menu of the oligo-lists button in every window); here they are named and added.
//
// The button is gold while no list exists (the invitation: the data link is missing) and takes the normal look with a gold icon once there is one (the name field
// above stays the most prominent element). It is never blue: the start screen's one next step is the plasmid folder or the construct name (#61).
import type { OligoTablesApi } from '../io/useOligoTables'
import { oligoSourceId } from '../io/oligoTableStore'
import DataLinkButton from '../ui/DataLinkButton'
import { BUSY_REASON, OLIGO_LIST_FORMAT, OligoListChip, useAskRemoveOligoList, useOligoFilePicking } from './OligoTablePicker'

export default function OligoListsRow({ api }: { api: OligoTablesApi }) {
  const { pick, input } = useOligoFilePicking(api)
  const askRemove = useAskRemoveOligoList(api)
  return (
    <div className="app-quickopen__recent" role="group" aria-label="Oligo tables" style={{ marginTop: 8 }}>
      <span className="app-quickopen__recenthead">Oligo tables</span>
      {api.tables.map((t) => (
        <OligoListChip key={oligoSourceId(t)} t={t} onRemove={() => askRemove(t)} />
      ))}
      <DataLinkButton what="oligo table" size="small" linked={api.tables.length > 0} style={{ fontSize: 11 }} onClick={pick} disabled={api.busy} title={api.busy ? BUSY_REASON : OLIGO_LIST_FORMAT} />
      {input}
    </div>
  )
}
