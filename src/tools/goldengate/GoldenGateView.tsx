// The Golden Gate assembly window. Left: the folder's fragments, searched by plasmid name, annotation
// or overhang. Right: the selected plasmids as an assembly, in ring order once a ring closes, with
// each missing link offered as the folder fragments that would fill it. "Open product" opens the
// assembled construct as an ordinary sequence window, so it gets all three maps and every module.
//
// Nothing in here knows a system: the order comes from the overhang sequences (assemble.ts); the
// system only names the overhangs and gives the enzyme (overhangSystems.ts).
import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { FolderChips, ScanNotice } from '../../workspace/FolderBar'
import { useLibraryIndex } from '../../search/useLibraryIndex'
import { folderKey } from '../../io/useFolderSet'
import { useConfirm } from '../../workspace/confirmService'
import { useDebouncedValue } from '../../util/useDebouncedValue'
import { keyActivate } from '../../util/keyActivate'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { formatNumber } from '../../util/formatNumber'
import { CHROME_BG, CHROME_MUTED } from '../../ui/chromeColors'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import { productFileName, productOf } from './assemble'
import { noAssemblyMessage, noRingMessage, productUnavailableReason } from './assemblyState'
import { idsOfChosen, withChosen, withoutChosen, type ChosenPart } from './chosenParts'
import { COUNTER_SELECTION_MARKERS } from './counterSelection'
import { GOLDEN_GATE_FOLDERS_KEY } from './goldenGateFolders'
import { COMBINED_FEATURE_EXAMPLE } from '../../search/librarySearch'
import { groupIdentical, groupMemberNames, onePerPlasmid, type FragmentGroup, type IndexedFragment } from './fragmentIndex'
import {
  deleteUserSystem,
  isEditedBuiltIn,
  newSystemId,
  overhangLabel,
  saveUserSystem,
  setSelectedSystemId,
  type OverhangSystem,
} from './overhangSystems'
import { resolveEnzyme } from './systemEnzyme'
import SystemEditor from './SystemEditor'
import { useSystems } from './useSystems'
import { MAX_ROWS, useFragmentsAndAssembly } from './useFragmentsAndAssembly'
import WipBadge from '../../ui/WipBadge'

// The header of the fragment list stays in view while the list scrolls. Its text is dimmed by colour, not by opacity: an opaque header is
// what keeps the rows scrolling beneath it from showing through.
const listTh: CSSProperties = {
  ...toolTh,
  opacity: 1,
  color: 'rgba(232,236,242,0.7)',
  position: 'sticky',
  top: 0,
  zIndex: 1,
  background: CHROME_BG,
  borderBottom: 'none',
  boxShadow: 'inset 0 -1px 0 rgba(255,255,255,0.15)',
}

export default function GoldenGateView({ onOpenFile }: { onOpenFile: (filename: string, content: string) => void }) {
  const confirm = useConfirm()
  // the systems and the chosen one are read from the store of overhangSystems.ts, not copied into this window (useSystems.ts)
  const { systems, systemId } = useSystems()
  const system = systems.find((s) => s.id === systemId) ?? systems[0]
  // The enzymes are read again when they change (a custom enzyme made while this window is open): the system's enzyme is resolved under the current definitions.
  const enzymeDefs = useEnzymeDefs()
  const enzyme = useMemo(() => (system ? resolveEnzyme(system.enzyme) : undefined), [system, enzymeDefs])
  // the window's OWN folders (the kit's plasmids), never the general plasmid folders of Quick-open and Search library. The files are read again every time the window opens (the stored index
  // shows meanwhile): the product is built from the files as they are now (whole-app review stage 2, ggB-01).
  const { folderSet, index: growingIndex, completeIndex, scanning, scan, rescan } = useLibraryIndex(GOLDEN_GATE_FOLDERS_KEY, { rescanStoredIndex: true })
  // A rescan publishes its growing partial index over the complete one, and the parts that are chosen but not read yet are missing from it: the ring the assembly had closed fell apart
  // until the scan ended (whole-app review stage 2, gg-08). So while a scan runs, the index of the last COMPLETE scan stays in use where there is one; the first scan of a set has
  // none, and its partial index is what shows.
  const index = scanning && completeIndex ? completeIndex : growingIndex

  const [query, setQuery] = useState('')
  // the search runs on the settled copy of the text; adding a part empties the field and the copy together (add)
  const [debounced, setDebounced] = useDebouncedValue(query, 120)
  // what is chosen is kept as FILES (folder and path), not as the ids the lists carry: such an id names the folder by its number in the set (chosenParts.ts)
  const [selected, setSelected] = useState<ChosenPart[]>([])
  const [editing, setEditing] = useState<OverhangSystem | null>(null)

  const records = index?.records
  // The records name their folder by its NUMBER in the set they were read from. The set (`folderSet.folders`) changes a moment before the index follows, and until it does the
  // records of the old set are on show: so the identities of the folders are taken at the moment the records arrive, and the ids of the chosen parts are made with them.
  const folderIds = folderSet.folders.map(folderKey)
  const recordsOf = useRef<{ records: typeof records; folders: string[] }>({ records, folders: folderIds })
  if (recordsOf.current.records !== records) recordsOf.current = { records, folders: folderIds }
  const recordFolders = recordsOf.current.folders
  const selectedIds = useMemo(() => idsOfChosen(selected, recordFolders), [selected, recordFolders])
  const [showEmpty, setShowEmpty] = useState(false)
  const { emptyCount, fragments, selectedParts, state, rows, groups, shownGroups, shownKeys, gaps, ends, assemblyRows } = useFragmentsAndAssembly({ records, enzyme, system, query: debounced, showEmpty, selectedIds })
  const label = (o: string) => overhangLabel(system, o)

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [productName, setProductName] = useState('')
  const expand = (key: string) => setExpanded((s) => new Set(s).add(key))

  const searchRef = useRef<HTMLInputElement>(null)
  // Choosing a part ends that search: the field is emptied (the filter with it, both sides at once) and
  // takes the focus back, so the next part can be typed straight away.
  const add = (id: string) => {
    setSelected((s) => withChosen(s, id, recordFolders))
    setQuery('')
    setDebounced('')
    searchRef.current?.focus()
  }
  const remove = (id: string) => setSelected((s) => withoutChosen(s, id, recordFolders))
  // Clear throws away every chosen part: it asks first
  const clearAssembly = async () => {
    const n = selectedParts.length
    const ok = await confirm({ title: 'Clear assembly', message: `Remove ${n === 1 ? 'the part' : `all ${n} parts`} from the assembly?`, confirmLabel: 'Clear', danger: true })
    if (!ok) return
    setSelected([])
    setProductName('')
  }

  // A one-way reaction leaves no recognition site in its product: a ring that still has one is cut
  // again, so it is shown but never offered as a product.
  const productReason = productUnavailableReason(state?.ring ?? null, enzyme?.name)
  const productOk = !!state?.ring && productReason === null
  const openProduct = () => {
    if (!state?.ring || !productOk) return
    // the name the user typed (cleaned for a file name), else the default
    const name = productFileName(productName, `Assembly of ${state.ring.placements.length} parts`)
    const product = productOf(state.ring, label, name)
    onOpenFile(`${name}.gb`, genbankTextOfRebuilt({ ...product }))
  }

  const startNew = () => setEditing({ id: newSystemId(), name: '', enzyme: system?.enzyme ?? 'BsaI', overhangs: [], placeholders: [...COUNTER_SELECTION_MARKERS] })
  const startEdit = () => {
    if (system) setEditing({ ...system })
  }

  if (!folderSet.supported) return <div style={{ ...toolBody, ...toolMuted }}>This build does not support folder selection.</div>

  return (
    <div style={toolRoot}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span style={toolMuted}>System</span>
        <select className="bp3-input bp3-small" style={{ width: 170 }} value={system?.id ?? ''} onChange={(e) => setSelectedSystemId(e.target.value)}>
          {systems.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span style={{ ...toolMuted, minWidth: 80 }}>{system?.enzyme}</span>
        <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={startNew}>
          New system
        </button>
        <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={startEdit} disabled={!system}>
          Settings
        </button>
        <WipBadge module="tool:golden-gate" />
        <span style={{ flex: 1 }} />
        <FolderChips folders={folderSet.folders} onRemove={(i) => void folderSet.removeFolder(i)} onAdd={() => void folderSet.addFolder()} style={{ padding: 0, borderBottom: 'none' }}>
          {folderSet.folders.length > 0 && (
            <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ fontSize: 11 }} disabled={!!scanning} title="Re-read all folders" onClick={() => void rescan()}>
              ⟳ Rescan
            </button>
          )}
        </FolderChips>
      </div>
      <ScanNotice scan={scan} />

      {editing && (
        <SystemEditor
          key={editing.id}
          draft={editing}
          existing={systems.some((s) => s.id === editing.id)}
          records={records}
          edited={isEditedBuiltIn(editing.id)}
          onCancel={() => setEditing(null)}
          onSave={(s) => {
            saveUserSystem(s)
            setSelectedSystemId(s.id)
            setEditing(null)
          }}
          onDuplicate={(s) => setEditing({ ...s, id: newSystemId(), name: `${s.name} (copy)`, builtIn: false })}
          onDelete={async () => {
            // a shipped system is not deleted, its edits are dropped
            const shipped = !!editing.builtIn
            const ok = await confirm(
              shipped
                ? { title: 'Restore defaults', message: `Restore the shipped settings of "${editing.name}"?`, confirmLabel: 'Restore', danger: true }
                : { title: 'Delete system', message: `Delete the overhang system "${editing.name}"?`, confirmLabel: 'Delete', danger: true },
            )
            if (!ok) return
            deleteUserSystem(editing.id)
            if (!shipped) setSelectedSystemId(systems[0]?.id ?? '')
            setEditing(null)
          }}
        />
      )}

      {!enzyme && <div style={{ ...toolNote, margin: '8px 12px 0' }}>Unknown enzyme: {system?.enzyme}</div>}

      <div style={{ ...toolBody, display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)', gap: 14, overflow: 'hidden' }}>
        {/* LEFT: the folder's fragments; without a folder the one thing to do is to choose it */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
          {folderSet.restored && folderSet.folders.length === 0 && (
            <div>
              <button
                type="button"
                className="bp3-button bp3-intent-primary"
                title="The folder with the plasmids of this system; subfolders are included"
                onClick={() => void folderSet.addFolder()}
              >
                Choose plasmid folder…
              </button>
            </div>
          )}
          {folderSet.folders.length > 0 && (
            <>
          <div className="bp3-input-group bp3-small">
            <span className="bp3-icon bp3-icon-search" />
            <input className="bp3-input bp3-small" style={{ width: '100%' }} placeholder="Plasmid, feature or overhang" title={`A plus sign combines features of one plasmid, e.g. "${COMBINED_FEATURE_EXAMPLE}"`} ref={searchRef} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div style={toolMuted}>
            {scanning
              ? `Reading files … ${scanning.done}/${scanning.total}`
              : `${formatNumber(rows.length)} of ${formatNumber(fragments.length)} fragments in ${formatNumber(records?.length ?? 0)} plasmids`}
            {!scanning && emptyCount > 0 && (
              <>
                {' · '}
                <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ fontSize: 12, padding: '0 4px' }} title={showEmpty ? 'Hide them again' : 'Show them'} onClick={() => setShowEmpty((s) => !s)}>
                  {showEmpty ? `${emptyCount} empty vectors shown` : `${emptyCount} empty vector${emptyCount === 1 ? '' : 's'} hidden`}
                </button>
              </>
            )}
            {!!index?.failed.length && <span style={{ color: '#E4A15C' }}> · {index.failed.length} unreadable</span>}
          </div>
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 4 }}>
            <table style={toolTable}>
              <thead>
                <tr>
                  <th style={listTh}>Plasmid</th>
                  <th style={listTh}>Overhangs</th>
                  <th style={{ ...listTh, textAlign: 'right' }}>bp</th>
                  <th style={listTh}>Contains</th>
                </tr>
              </thead>
              <tbody>
                {shownGroups.map((g, i) => {
                  // a member that is already chosen stands for its group (the others no longer fit beside it, so it is alone then)
                  const chosen = g.members.find((m) => selectedIds.includes(m.partId))
                  const f = chosen ?? g.first
                  return <FragmentRow key={shownKeys[i]} f={f} group={g} label={label} added={!!chosen} onAdd={() => add(f.partId)} />
                })}
              </tbody>
            </table>
            {groups.length > MAX_ROWS && <div style={{ ...toolMuted, padding: 8 }}>{formatNumber(groups.length - MAX_ROWS)} more, narrow the search.</div>}
          </div>
            </>
          )}
        </div>

        {/* RIGHT: the assembly */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0, overflow: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong>Assembly</strong>
            <span style={{ flex: 1 }} />
            {selectedParts.length > 0 && (
              <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => void clearAssembly()}>
                Clear
              </button>
            )}
            <input
              className="bp3-input bp3-small"
              aria-label="Product name"
              style={{ flex: '1 1 120px', minWidth: 100, maxWidth: 240 }}
              placeholder={state?.ring ? `Assembly of ${state.ring.placements.length} parts` : 'Product name'}
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && productOk) openProduct()
              }}
            />
            <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={!productOk} title={productReason ?? undefined} onClick={openProduct}>
              Open product
            </button>
          </div>

          {!state && <div style={toolMuted}>{noAssemblyMessage(selectedParts.length)}</div>}

          {state && (
            <>
              <div>
                {state.ring ? (
                  <>
                    Ring closed, {formatNumber(state.ring.length)} bp
                    {(state.ring.sites === 0 || state.otherRings > 0) && (
                      <span style={toolMuted}>
                        {' · '}
                        {[
                          state.ring.sites === 0 ? `no ${enzyme?.name} site left` : '',
                          state.otherRings > 0 ? `${state.otherRings}${state.truncated ? '+' : ''} other closed ring${state.otherRings === 1 ? '' : 's'} with these parts` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </>
                ) : selectedParts.length < 2 ? (
                  <span style={toolMuted}>One part selected.</span>
                ) : (
                  <span>{noRingMessage(state.truncated)}</span>
                )}
              </div>

              {state.ring && state.ring.sites > 0 && (
                <div style={toolNote}>
                  {state.ring.sites} {enzyme?.name} site{state.ring.sites === 1 ? '' : 's'} remain in the ring: the reaction cuts it again.
                </div>
              )}

              {assemblyRows.length > 0 && (
                <table style={toolTable}>
                  <thead>
                    <tr>
                      <th style={toolTh}>Part</th>
                      <th style={toolTh}>Overhangs</th>
                      <th style={{ ...toolTh, textAlign: 'right' }}>bp</th>
                      {state.ring && <th style={{ ...toolTh, textAlign: 'right' }}>Position</th>}
                      <th style={toolTh} />
                    </tr>
                  </thead>
                  <tbody>
                    {assemblyRows.flatMap((group, gi) =>
                      group.map((r, ri) => (
                        // one table for every chain, so the columns line up; a heavier rule starts the next chain
                        <tr key={r.id} style={gi > 0 && ri === 0 ? { borderTop: '2px solid rgba(255,255,255,0.22)' } : undefined}>
                          <td style={toolTd}>{r.name}</td>
                          <td style={{ ...toolTd, whiteSpace: 'nowrap' }}>{r.left ? `${label(r.left)} to ${label(r.right)}${r.reversed ? ' (reversed)' : ''}` : ''}</td>
                          <td style={{ ...toolTd, textAlign: 'right' }}>{r.length != null ? formatNumber(r.length) : ''}</td>
                          {state.ring && <td style={{ ...toolTd, textAlign: 'right', color: CHROME_MUTED }}>{r.span}</td>}
                          <td style={{ ...toolTd, textAlign: 'right' }}>
                            <button type="button" className="bp3-button bp3-minimal bp3-small" aria-label={`Remove ${r.name}`} title="Remove" onClick={() => remove(r.id)}>
                              ×
                            </button>
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              )}

              {state.notes.map((n) => (
                <div key={n.partId} style={toolNote}>
                  {n.partName}: {n.text}
                </div>
              ))}

              {!state.ring &&
                gaps.map((g) => {
                  const key = `gap|${g.from}|${g.to}`
                  return (
                    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div>
                        Missing: {label(g.from)} to {label(g.to)}
                      </div>
                      <CandidateChips candidates={g.candidates} all={expanded.has(key)} onAdd={add} onMore={() => expand(key)} />
                    </div>
                  )
                })}

              {!state.ring &&
                ends.map((e) => {
                  const key = `end|${e.side}|${e.overhang}`
                  return (
                    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div>
                        {e.side === 'after' ? 'After' : 'Before'} {label(e.overhang)}
                      </div>
                      <CandidateChips candidates={e.candidates} all={expanded.has(key)} onAdd={add} onMore={() => expand(key)} />
                    </div>
                  )
                })}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

const CHIPS_SHOWN = 14

function CandidateChips({ candidates, all, onAdd, onMore }: { candidates: IndexedFragment[]; all: boolean; onAdd: (partId: string) => void; onMore: () => void }) {
  // one chip per plasmid: two of its fragments for the same gap are one action; then one chip per part: plasmids that give the same fragment are one chip with their number
  const plasmids = onePerPlasmid(candidates)
  const groups = groupIdentical(plasmids)
  const shown = all ? groups : groups.slice(0, CHIPS_SHOWN)
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {shown.map((g) => (
        <button
          key={g.first.partId}
          type="button"
          className="bp3-button bp3-small"
          title={[g.members.length > 1 ? `Identical fragment in ${formatNumber(g.members.length)} plasmids: ${groupMemberNames(g)}` : '', g.first.contains.slice(0, 6).join(', ')].filter(Boolean).join('\n')}
          onClick={() => onAdd(g.first.partId)}
        >
          {g.first.partName}
          {g.members.length > 1 && <span style={{ color: CHROME_MUTED, marginLeft: 6 }}>×{formatNumber(g.members.length)}</span>}
        </button>
      ))}
      {!all && groups.length > CHIPS_SHOWN && (
        <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={onMore}>
          {groups.length - CHIPS_SHOWN} more
        </button>
      )}
    </div>
  )
}

function FragmentRow({ f, group, label, added, onAdd }: { f: IndexedFragment; group: FragmentGroup; label: (o: string) => string; added: boolean; onAdd: () => void }) {
  // the plasmids that give this same fragment stand in ONE row: the first (or the chosen) one is named, the number follows, the tooltip names them all
  const n = group.members.length
  return (
    // the row adds the part: the hover and focus marks come from the pick-row class (index.css); a part already chosen is dimmed and marked
    <tr role="button" tabIndex={0} className={added ? 'pick-row is-picked' : 'pick-row'} style={{ opacity: added ? 0.45 : 1 }} aria-label={`${added ? 'Chosen part' : 'Add part'}: ${f.partName}${n > 1 ? `, identical in ${formatNumber(n)} plasmids` : ''}, ${label(f.left)} to ${label(f.right)}`} onClick={onAdd} onKeyDown={keyActivate(onAdd)}>
      <td style={{ ...toolTd, whiteSpace: 'nowrap' }} title={n > 1 ? `Identical fragment in ${formatNumber(n)} plasmids: ${groupMemberNames(group)}` : undefined}>
        {added ? '✓ ' : ''}
        {f.partName}
        {n > 1 && <span style={{ color: CHROME_MUTED, marginLeft: 8 }}>×{formatNumber(n)}</span>}
      </td>
      <td style={{ ...toolTd, whiteSpace: 'nowrap' }}>
        {label(f.left)} to {label(f.right)}
      </td>
      <td style={{ ...toolTd, textAlign: 'right' }}>{formatNumber(f.length)}</td>
      {/* the cell takes the width that is left; what does not fit is cut off and stands in full in the tooltip */}
      <td style={{ ...toolTd, color: CHROME_MUTED, width: '100%', maxWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.contains.join(', ')}>
        {f.contains.slice(0, 8).join(', ')}
      </td>
    </tr>
  )
}
