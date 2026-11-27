// The Golden Gate assembly window. Left: the folder's fragments, searched by plasmid name, annotation
// or overhang. Right: the selected plasmids as an assembly, in ring order once a ring closes, with
// each missing link offered as the folder fragments that would fill it. "Open product" opens the
// assembled construct as an ordinary sequence window, so it gets all three maps and every module.
//
// Nothing in here knows a system: the order comes from the overhang sequences (assemble.ts); the
// system only names the overhangs and gives the enzyme (overhangSystems.ts).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { FolderChips, ScanNotice } from '../../workspace/FolderBar'
import { useLibraryIndex } from '../../search/useLibraryIndex'
import { folderKey } from '../../io/useFolderSet'
import { useConfirm } from '../../workspace/confirmService'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { formatNumber } from '../../util/formatNumber'
import { revComp } from '../../util/dna'
import { CHROME_BG, CHROME_MUTED } from '../../ui/chromeColors'
import EnzymeCombobox from '../../enzymes/EnzymeCombobox'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import { productFileName, productOf, type PartDigest } from './assemble'
import { assemblyState, noAssemblyMessage, noRingMessage } from './assemblyState'
import { idsOfChosen, withChosen, withoutChosen, type ChosenPart } from './chosenParts'
import { COUNTER_SELECTION_MARKERS, cdsNamesIn, markerFromFolder, resolveTypedGene, withMarker, type CounterSelectionMarker } from './counterSelection'
import { GOLDEN_GATE_FOLDERS_KEY } from './goldenGateFolders'
import type { SearchRecord } from '../../search/librarySearch'
import { fragmentKeys, fragmentMatcher, fragmentsThatFit, groupIdentical, groupMemberNames, indexFragments, onePerPlasmid, overhangsInFolder, partOf, recordId, siteFree, slotsCarrying, withoutEmptyVectors, type FragmentGroup, type IndexedFragment } from './fragmentIndex'
import {
  SYSTEMS_CHANGED_EVENT,
  cleanOverhang,
  deleteUserSystem,
  getAllSystems,
  getSelectedSystemId,
  isEditedBuiltIn,
  newSystemId,
  overhangLabel,
  overhangOrder,
  overhangRowsToAdd,
  placeholdersOf,
  saveUserSystem,
  setSelectedSystemId,
  type OverhangSystem,
} from './overhangSystems'
import { resolveEnzyme, systemEnzymeOptions } from './systemEnzyme'
import WipBadge from '../../ui/WipBadge'
import { moduleInfoOf } from '../../workspace/moduleCatalog'

const MAX_ROWS = 400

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

function useSystems(): OverhangSystem[] {
  const [systems, setSystems] = useState(getAllSystems)
  useEffect(() => {
    const refresh = () => setSystems(getAllSystems())
    window.addEventListener(SYSTEMS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(SYSTEMS_CHANGED_EVENT, refresh)
  }, [])
  return systems
}

const keyActivate = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    fn()
  }
}

export default function GoldenGateView({ onOpenFile }: { onOpenFile: (filename: string, content: string) => void }) {
  const confirm = useConfirm()
  const systems = useSystems()
  const [systemId, setSystemId] = useState(getSelectedSystemId)
  const system = systems.find((s) => s.id === systemId) ?? systems[0]
  // The enzymes are read again when they change (a custom enzyme made while this window is open): the system's enzyme is resolved under the current definitions.
  const enzymeDefs = useEnzymeDefs()
  const enzyme = useMemo(() => (system ? resolveEnzyme(system.enzyme) : undefined), [system, enzymeDefs])
  // the window's OWN folders (the kit's plasmids), never the general plasmid folders of Quick-open and Search library
  const { folderSet, index: growingIndex, completeIndex, scanning, scan, rescan } = useLibraryIndex(GOLDEN_GATE_FOLDERS_KEY)
  // A rescan publishes its growing partial index over the complete one, and the parts that are chosen but not read yet are missing from it: the ring the assembly had closed fell apart
  // until the scan ended (whole-app review stage 2, gg-08). So while a scan runs, the index of the last COMPLETE scan stays in use where there is one; the first scan of a set has
  // none, and its partial index is what shows.
  const index = scanning && completeIndex ? completeIndex : growingIndex

  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  // what is chosen is kept as FILES (folder and path), not as the ids the lists carry: such an id names the folder by its number in the set (chosenParts.ts)
  const [selected, setSelected] = useState<ChosenPart[]>([])
  const [editing, setEditing] = useState<OverhangSystem | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 120)
    return () => clearTimeout(t)
  }, [query])

  const records = index?.records
  // The records name their folder by its NUMBER in the set they were read from. The set (`folderSet.folders`) changes a moment before the index follows, and until it does the
  // records of the old set are on show: so the identities of the folders are taken at the moment the records arrive, and the ids of the chosen parts are made with them.
  const folderIds = folderSet.folders.map(folderKey)
  const recordsOf = useRef<{ records: typeof records; folders: string[] }>({ records, folders: folderIds })
  if (recordsOf.current.records !== records) recordsOf.current = { records, folders: folderIds }
  const recordFolders = recordsOf.current.folders
  const selectedIds = useMemo(() => idsOfChosen(selected, recordFolders), [selected, recordFolders])
  const [showEmpty, setShowEmpty] = useState(false)
  const everything = useMemo(() => (records && enzyme ? siteFree(indexFragments(records, enzyme, placeholdersOf(system))) : []), [records, enzyme, system])
  // Empty vectors (a counter-selection gene in the slot) make level-0 plasmids; they are no part of an assembly.
  const containerIds = useMemo(() => new Set(everything.filter((f) => f.marker).map((f) => f.partId)), [everything])
  const emptyCount = containerIds.size // plasmids, not slots: a vector with two placeholder slots is one empty vector
  const fragments = useMemo(() => (showEmpty ? everything : withoutEmptyVectors(everything)), [everything, showEmpty])
  const order = useMemo(() => overhangOrder(system), [system])
  const label = (o: string) => overhangLabel(system, o)

  // The search field filters BOTH sides: the list on the left and the suggestions on the right.
  const match = useMemo(() => fragmentMatcher(debounced, system), [debounced, system])
  const selectedParts = useMemo(() => {
    const byId = new Map((records ?? []).map((r) => [recordId(r), r]))
    return selectedIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r).map(partOf)
  }, [records, selectedIds])

  const state = useMemo(
    () => (enzyme && selectedParts.length ? assemblyState(selectedParts, enzyme, system, fragments, containerIds) : null),
    [selectedParts, enzyme, system, fragments, containerIds],
  )

  const rows = useMemo(() => {
    const rank = (o: string) => order.get(o) ?? order.get(revComp(o)) ?? 999
    // What is already chosen takes its slots: a fragment that no longer fits beside it is not listed (a chosen
    // part stays, with its check mark).
    const fits = new Set(fragmentsThatFit(fragments, state?.used ?? [], containerIds))
    return fragments
      .filter(match)
      .filter((f) => fits.has(f))
      .sort(
        (a, b) =>
          Number(a.siteCount > 0) - Number(b.siteCount > 0) ||
          rank(a.left) - rank(b.left) ||
          rank(a.right) - rank(b.right) ||
          a.partName.localeCompare(b.partName, undefined, { numeric: true, sensitivity: 'base' }),
      )
  }, [fragments, match, order, state, containerIds])

  // Fragments that are the same part (same overhangs, bases and annotations) are ONE row with their number: a folder of vectors built on
  // one backbone lists that backbone once. Grouped after the filter, so a search for one plasmid's name gives that plasmid.
  const groups = useMemo(() => groupIdentical(rows), [rows])
  // a row keeps its key while the list is filtered or sorted (fragmentKeys), so the search field does not rebuild the rows
  const shownGroups = useMemo(() => groups.slice(0, MAX_ROWS), [groups])
  const shownKeys = useMemo(() => fragmentKeys(shownGroups.map((g) => g.first)), [shownGroups])

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [productName, setProductName] = useState('')
  const gaps = useMemo(() => (state?.gaps ?? []).map((g) => ({ ...g, candidates: g.candidates.filter(match) })).filter((g) => g.candidates.length), [state, match])
  const ends = useMemo(() => (state?.ends ?? []).map((e) => ({ ...e, candidates: e.candidates.filter(match) })).filter((e) => e.candidates.length), [state, match])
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
  const chooseSystem = (id: string) => {
    setSystemId(id)
    setSelectedSystemId(id)
  }

  // A one-way reaction leaves no recognition site in its product: a ring that still has one is cut
  // again, so it is shown but never offered as a product.
  const productOk = !!state?.ring && state.ring.sites === 0
  const openProduct = () => {
    if (!state?.ring || !productOk) return
    // the name the user typed (cleaned for a file name), else the default
    const name = productFileName(productName, `Assembly of ${state.ring.placements.length} parts`)
    const product = productOf(state.ring, label, name)
    onOpenFile(`${name}.gb`, genbankTextOfRebuilt({ ...product }))
  }

  const lengthOf = (d: PartDigest | undefined, left: string, right: string): number | undefined =>
    d?.fragments.find((f) => (f.left === left && f.right === right) || (revComp(f.right) === left && revComp(f.left) === right))?.length

  // The rows of the assembly table: ring order once a ring closes, otherwise chain by chain.
  type AssemblyRow = { id: string; name: string; left: string; right: string; length?: number; span?: string; reversed?: boolean }
  const assemblyRows: AssemblyRow[][] = useMemo(() => {
    if (!state) return []
    const digestOf = new Map(state.digests.map((d) => [d.part.id, d]))
    if (state.ring) {
      let pos = 1
      return [
        state.ring.placements.map((p) => {
          const span = `${formatNumber(pos)}-${formatNumber(pos + p.seq.length - 1)}`
          pos += p.seq.length
          return { id: p.part.id, name: p.part.name, left: p.left, right: p.right, length: p.seq.length, span, reversed: p.flipped }
        }),
      ]
    }
    const placed = new Set(state.chains.flatMap((c) => c.links.map((l) => l.partId)))
    const groups: AssemblyRow[][] = state.chains.map((c) =>
      c.links.map((l) => ({ id: l.partId, name: digestOf.get(l.partId)?.part.name ?? l.partId, left: l.left, right: l.right, length: lengthOf(digestOf.get(l.partId), l.left, l.right) })),
    )
    // plasmids that could not be placed (no site, no overhang) still appear, so nothing vanishes
    const rest = state.digests.filter((d) => !placed.has(d.part.id)).map((d) => ({ id: d.part.id, name: d.part.name, left: '', right: '' }))
    return rest.length ? [...groups, rest] : groups
  }, [state])

  const startNew = () => setEditing({ id: newSystemId(), name: '', enzyme: system?.enzyme ?? 'BsaI', overhangs: [], placeholders: [...COUNTER_SELECTION_MARKERS] })
  const startEdit = () => {
    if (system) setEditing({ ...system })
  }

  if (!folderSet.supported) return <div style={{ ...toolBody, ...toolMuted }}>This build does not support folder selection.</div>

  return (
    <div style={toolRoot}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span style={toolMuted}>System</span>
        <select className="bp3-input bp3-small" style={{ width: 170 }} value={system?.id ?? ''} onChange={(e) => chooseSystem(e.target.value)}>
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
        {moduleInfoOf('tool:golden-gate')?.wip && <WipBadge />}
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
            chooseSystem(s.id)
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
            if (!shipped) chooseSystem(systems[0]?.id ?? '')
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
            <input className="bp3-input bp3-small" style={{ width: '100%' }} placeholder="Plasmid, feature or overhang" title={'A plus sign combines features of one plasmid, e.g. "GFP + NOS terminator"'} ref={searchRef} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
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
            <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={!productOk} onClick={openProduct}>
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
                    {(state.ring.sites === 0 || state.ringCount > 1) && (
                      <span style={toolMuted}>
                        {' · '}
                        {[
                          state.ring.sites === 0 ? `no ${enzyme?.name} site left` : '',
                          state.ringCount > 1 ? `${state.ringCount - 1}${state.truncated ? '+' : ''} other closed ring${state.ringCount === 2 ? '' : 's'} with these parts` : '',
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

const fieldRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }

function SystemEditor({
  draft,
  existing,
  records,
  edited,
  onSave,
  onCancel,
  onDuplicate,
  onDelete,
}: {
  draft: OverhangSystem
  existing: boolean
  records: readonly SearchRecord[] | undefined
  /** A shipped system the user has changed: its edits can be dropped. */
  edited: boolean
  onSave: (s: OverhangSystem) => void
  onCancel: () => void
  onDuplicate: (s: OverhangSystem) => void
  onDelete: () => void
}) {
  const [name, setName] = useState(draft.name)
  const [enzymeName, setEnzymeName] = useState(draft.enzyme)
  const [rows, setRows] = useState(draft.overhangs.map((o) => ({ ...o })))
  const [genes, setGenes] = useState<CounterSelectionMarker[]>([...placeholdersOf(draft)])
  const [geneQuery, setGeneQuery] = useState('')
  const [geneNote, setGeneNote] = useState<{ text: string; warn: boolean } | null>(null)
  // read again when the enzymes change; resolved once per name, not on every keystroke in the dialog
  const enzymeDefs = useEnzymeDefs()
  const enzymeDef = useMemo(() => resolveEnzyme(enzymeName), [enzymeName, enzymeDefs])
  const enzymeOk = !!enzymeDef
  const enzymeOptions = useMemo(systemEnzymeOptions, [enzymeDefs])
  // what stops Save, said on the button: the condition that was actually tested
  const blocked = name.trim() === '' ? 'A name is required' : !enzymeOk ? 'An enzyme is required' : !rows.some((r) => cleanOverhang(r.seq)) ? 'At least one overhang is required' : ''
  const valid = blocked === ''
  // read under the enzyme typed here, at the click: a new system is usually started with another enzyme than the one on screen
  const addFound = () => {
    if (!records || !enzymeDef) return
    const have = new Set(rows.map((r) => cleanOverhang(r.seq)))
    setRows([...rows, ...overhangRowsToAdd(overhangsInFolder(records, enzymeDef), have).map((o) => ({ seq: o, name: '' }))])
  }
  const cdsNames = useMemo(() => (records ? cdsNamesIn(records) : []), [records])
  const suggestions = useMemo(() => {
    const q = geneQuery.trim().toLowerCase()
    if (!q) return []
    const have = new Set(genes.map((g) => g.name.toLowerCase()))
    return cdsNames.filter((c) => c.name.toLowerCase().includes(q) && !have.has(c.name.toLowerCase())).slice(0, 8)
  }, [cdsNames, geneQuery, genes])
  const missingBuiltIn = COUNTER_SELECTION_MARKERS.filter((m) => !genes.some((g) => g.name.toLowerCase() === m.name.toLowerCase()))
  const addGene = (marker: CounterSelectionMarker | null, label: string) => {
    if (!marker) {
      // the condition that was tested: without a folder read nothing could be looked for
      setGeneNote({ text: records ? `No CDS named ${label} translates in the folders` : 'No plasmid folder has been read', warn: true })
      return
    }
    // what the gene would take out of the list, said once when it is added
    const n = records && enzymeDef ? slotsCarrying(records, enzymeDef, marker) : 0
    setGeneNote({ text: `${marker.name} hides ${formatNumber(n)} slot${n === 1 ? '' : 's'} in the folders`, warn: false })
    setGenes((g) => withMarker(g, marker))
    setGeneQuery('')
  }
  // Enter takes the gene of the text typed in full (a gene the system lists is not added again), and only else the first suggestion
  const addTypedGene = () => {
    const typed = geneQuery.trim()
    if (!typed) return
    const gene = resolveTypedGene(typed, genes, records, suggestions[0]?.name)
    addGene('listed' in gene ? gene.listed : records ? markerFromFolder(records, gene.name) : null, typed)
  }
  const current = (): OverhangSystem => ({
    id: draft.id,
    name: name.trim(),
    enzyme: enzymeName.trim(),
    overhangs: rows.map((r) => ({ seq: cleanOverhang(r.seq), name: r.name.trim() })).filter((r) => r.seq),
    placeholders: genes,
    builtIn: draft.builtIn,
  })
  return (
    <div style={{ padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={fieldRow}>
        <span style={toolMuted}>Name</span>
        <input className="bp3-input bp3-small" aria-label="System name" style={{ width: 180 }} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <span style={toolMuted}>Enzyme</span>
        {/* chosen from the enzymes that cut outside their site and leave an overhang, never typed */}
        <EnzymeCombobox options={enzymeOptions} value={enzymeName ? [enzymeName] : []} onChange={(v) => setEnzymeName(v[0] ?? '')} single listId="golden-gate-system-enzyme-list" ariaLabel="Enzyme" />
        {enzymeName && !enzymeOk && <span style={{ color: '#E4A15C', fontSize: 12 }}>Unknown enzyme</span>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {rows.map((r, i) => (
          <span key={i} style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
            <input className="bp3-input bp3-small" aria-label="Overhang bases" style={{ width: 70, fontFamily: 'ui-monospace, monospace' }} placeholder="bases" value={r.seq} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, seq: cleanOverhang(e.target.value) } : x)))} />
            <input className="bp3-input bp3-small" aria-label="Overhang name" style={{ width: 54 }} placeholder="name" value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <button type="button" className="bp3-button bp3-minimal bp3-small" aria-label="Remove overhang" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div style={fieldRow}>
        <button type="button" className="bp3-button bp3-small" onClick={() => setRows([...rows, { seq: '', name: '' }])}>
          + Overhang
        </button>
        <button type="button" className="bp3-button bp3-small" onClick={addFound} disabled={!records || !enzymeDef}>
          Add overhangs found in the folders
        </button>
      </div>
      <div style={fieldRow} title="Empty vectors carry one of these genes in place of the module; their slots are hidden from the list">
        <span style={toolMuted}>Placeholder genes</span>
        {genes.map((g) => (
          <span key={g.name} className="bp3-tag bp3-minimal" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {g.name}
            <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ minHeight: 0, padding: '0 3px' }} aria-label={`Remove ${g.name}`} onClick={() => setGenes(genes.filter((x) => x.name !== g.name))}>
              ×
            </button>
          </span>
        ))}
        {missingBuiltIn.map((m) => (
          <button key={m.name} type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => addGene(m, m.name)}>
            + {m.name}
          </button>
        ))}
        <input
          className="bp3-input bp3-small"
          aria-label="Add placeholder gene from the folders"
          style={{ width: 200 }}
          placeholder="CDS name in the folders"
          value={geneQuery}
          onChange={(e) => {
            setGeneQuery(e.target.value)
            setGeneNote(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addTypedGene()
          }}
        />
        {geneNote && <span style={{ color: geneNote.warn ? '#E4A15C' : CHROME_MUTED, fontSize: 12 }}>{geneNote.text}</span>}
      </div>
      {suggestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {suggestions.map((c) => (
            <button key={c.name} type="button" className="bp3-button bp3-small" onClick={() => addGene(records ? markerFromFolder(records, c.name) : null, c.name)}>
              {c.name} ({formatNumber(c.plasmids)})
            </button>
          ))}
        </div>
      )}
      <div style={fieldRow}>
        {existing && (
          <button type="button" className="bp3-button bp3-small" onClick={() => onDuplicate(current())}>
            Duplicate
          </button>
        )}
        <span style={{ flex: 1 }} />
        {existing && (!draft.builtIn || edited) && (
          <button type="button" className="bp3-button bp3-small bp3-intent-danger" onClick={onDelete}>
            {draft.builtIn ? 'Restore defaults' : 'Delete'}
          </button>
        )}
        <button type="button" className="bp3-button bp3-small" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={!valid} title={blocked || undefined} onClick={() => onSave(current())}>
          Save
        </button>
      </div>
    </div>
  )
}
