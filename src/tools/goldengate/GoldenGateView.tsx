// The Golden Gate assembly window. Left: the folder's fragments, searched by plasmid name, annotation
// or overhang. Right: the selected plasmids as an assembly, in ring order once a ring closes, with
// each missing link offered as the folder fragments that would fill it. "Open product" opens the
// assembled construct as an ordinary sequence window, so it gets all three maps and every module.
//
// Nothing in here knows a system: the order comes from the overhang sequences (assemble.ts); the
// system only names the overhangs and gives the enzyme (overhangSystems.ts).
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { FolderChips, ScanNotice } from '../../workspace/FolderBar'
import ChooseFolderButton from '../../workspace/ChooseFolderButton'
import { useLibraryIndex } from '../../search/useLibraryIndex'
import { folderKey } from '../../io/useFolderSet'
import { useConfirm } from '../../workspace/confirmService'
import { useDebouncedValue } from '../../util/useDebouncedValue'
import { keyActivate } from '../../util/keyActivate'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { formatNumber } from '../../util/formatNumber'
import { CHROME_BG, CHROME_MUTED } from '../../ui/chromeColors'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot, toolStickyBar, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import type { ToolResultApi } from '../toolTypes'
import { productFileName, productOf } from './assemble'
import { noAssemblyMessage, noRingMessage, productUnavailableReason, searchIsTheNextStep } from './assemblyState'
import { nextFieldClass } from '../../ui/nextStepField'
import { chipContent } from './candidateChips'
import { stepButton } from '../../ui/nextStep'
import { opensAMap } from '../../ui/opensAMap'
import { backboneIdOfChosen, concsOfChosen, idsOfChosen, unmarkedFlagsOfChosen, unmarkedIdsOfChosen, withAllMarkingOf, withBackboneOf, withChosen, withConcOf, withMarkingOf, withoutChosen, type ChosenPart } from './chosenParts'
import { AnnotateAllButton, AnnotateSwitch, ANNOTATE_PART_TOOLTIP_GOLDEN_GATE } from '../../ui/AnnotateSwitch'
import { annotateStateOf } from '../../ui/annotateState'
import { useRememberAnnotateSetting } from '../../ui/rememberedAnnotateSetting'
import { GOLDEN_GATE_ANNOTATE_KEY, openingAnnotateParts } from './rememberedAnnotateParts'
import { GOLDEN_GATE_FOLDERS_KEY } from './goldenGateFolders'
import { COMBINED_FEATURE_EXAMPLE } from '../../search/librarySearch'
import { chosenMemberOf, firstFragmentToAdd, groupIdentical, groupMemberNames, onePerPlasmid, recordId, type FragmentGroup, type IndexedFragment } from './fragmentIndex'
import {
  copyOfSystem,
  deleteUserSystem,
  isEditedBuiltIn,
  newSystemDraft,
  overhangLabel,
  overhangOrder,
  saveUserSystem,
  setSelectedSystemId,
  type OverhangSystem,
} from './overhangSystems'
import { resolveEnzyme } from './systemEnzyme'
import { digestionLigationWorkbook } from '../cloning/digestionLigationWorkbook'
import { XLSX_MIME, saveBytes } from '../../io/saveBytesNatively'
import { reactionOfAssembly } from './reactionOfAssembly'
import ReactionPanel from './ReactionVolumes'
import { openingReactionText, parseReactionOverrides, reactionSettingsOf, rememberReactionText, serializeReactionOverrides, type ReactionOverrides } from './reactionSettings'
import SlotRing from './SlotRing'
import { slotRingOf, type RingSegment } from './slotRingModel'
import SystemEditor from './SystemEditor'
import { useSystems } from './useSystems'
import { MAX_ROWS, useFragmentsAndAssembly } from './useFragmentsAndAssembly'
import WipBadge from '../../ui/WipBadge'
import SaveWindowButton from '../../ui/SaveWindowButton'
import { useToolDocument } from '../../workspace/useToolDocument'
import {
  foldersWithSaved,
  goldenGateDocumentOfPayload,
  goldenGateEmptyReason,
  goldenGateSnapshotOf,
  recordsOfSaved,
  savedPlasmidsOf,
  serializeGoldenGateDocument,
} from './goldenGateDocument'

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

export default function GoldenGateView({ onOpenFile, payload }: { onOpenFile: ToolResultApi['openFile']; payload?: unknown }) {
  const confirm = useConfirm()
  // A window opened from a file (.seqgoldengate, goldenGateDocument.ts) starts from what the file holds: its plasmids, its system and the enzyme as they were. A window opened empty has no document.
  const saved = useMemo(() => goldenGateDocumentOfPayload(payload), [payload])
  // the systems and the chosen one are read from the store of overhangSystems.ts, not copied into this window (useSystems.ts)
  const { systems, systemId } = useSystems()
  // A saved window works with the system and the enzyme it was saved with, and leaves this PC's list and choice of systems alone (a system of the user's own is no entry of another PC's list); choosing a system, or
  // saving the one in force from its settings, hands the window back to the store, which it follows as every window does.
  const [savedSystem, setSavedSystem] = useState(() => (saved ? { system: saved.system, enzyme: saved.enzyme } : null))
  const system = savedSystem ? savedSystem.system : (systems.find((s) => s.id === systemId) ?? systems[0])
  const systemRows = savedSystem && !systems.some((s) => s.id === savedSystem.system.id) ? [...systems, savedSystem.system] : systems
  // The enzymes are read again when they change (a custom enzyme made while this window is open): the system's enzyme is resolved under the current definitions.
  const enzymeDefs = useEnzymeDefs()
  const enzyme = useMemo(() => (savedSystem ? (savedSystem.enzyme ?? undefined) : system ? resolveEnzyme(system.enzyme) : undefined), [system, enzymeDefs, savedSystem])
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
  const [selected, setSelected] = useState<ChosenPart[]>(() => saved?.plasmids.map((p) => p.chosen) ?? [])
  // the setting of the assembly "Annotate parts" (the button beside Open product): it applies to every chosen part and is the default of a part chosen later; the switch of a part is the exception.
  // A window opened from a file has the setting of its file, any other opens with the one chosen last (remembered in local storage, rememberedAnnotateParts.ts).
  const [annotateParts, setAnnotateParts] = useState(() => openingAnnotateParts(saved?.list.annotateParts))
  useRememberAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY, annotateParts)
  const [editing, setEditing] = useState<OverhangSystem | null>(null)

  const records = index?.records
  // The records name their folder by its NUMBER in the set they were read from. The set (`folderSet.folders`) changes a moment before the index follows, and until it does the
  // records of the old set are on show: so the identities of the folders are taken at the moment the records arrive, and the ids of the chosen parts are made with them.
  const folderIds = folderSet.folders.map(folderKey)
  const recordsOf = useRef<{ records: typeof records; folders: string[] }>({ records, folders: folderIds })
  if (recordsOf.current.records !== records) recordsOf.current = { records, folders: folderIds }
  // the folders of the plasmids a saved window brought stand after those of the set, so that every chosen part has the number the lists carry it under (goldenGateDocument.foldersWithSaved)
  const recordFolders = useMemo(() => foldersWithSaved(recordsOf.current.folders, saved?.plasmids ?? []), [recordsOf.current.folders, saved])
  const heldRecords = useMemo(() => (saved ? recordsOfSaved(saved.plasmids, recordFolders) : undefined), [saved, recordFolders])
  const selectedIds = useMemo(() => idsOfChosen(selected, recordFolders), [selected, recordFolders])
  // the chosen parts whose plasmid is not written as a feature of its own in the product (the switch "Annotate part" of the assembly table)
  const unmarkedIds = useMemo(() => unmarkedIdsOfChosen(selected, recordFolders), [selected, recordFolders])
  const [showEmpty, setShowEmpty] = useState(false)
  const { emptyCount, fragments, selectedParts, state, rows, groups, groupsOfText, shownGroups, shownKeys, gaps, ends, assemblyRows } = useFragmentsAndAssembly({ records, heldRecords, enzyme, system, query: debounced, showEmpty, selectedIds })
  const label = (o: string) => overhangLabel(system, o)
  // The pipetting volumes of the closed ring. The stock of a plasmid and the backbone the user named are fields of the chosen parts (they travel in a saved window with the part); the settings of the reaction are
  // ONE text, remembered for the windows that open next and written into a saved window (reactionSettings.ts).
  const concOf = useMemo(() => concsOfChosen(selected, recordFolders), [selected, recordFolders])
  const backboneId = useMemo(() => backboneIdOfChosen(selected, recordFolders), [selected, recordFolders])
  const [reactionText, setReactionText] = useState(() => openingReactionText(saved?.list.reaction))
  const reactionSeen = useRef(reactionText)
  useEffect(() => {
    // a change after the window opened is remembered; the text the window opened with is not (opening a file is no choice)
    if (reactionSeen.current === reactionText) return
    reactionSeen.current = reactionText
    rememberReactionText(reactionText)
  }, [reactionText])
  const reactionOverrides = useMemo(() => parseReactionOverrides(reactionText), [reactionText])
  const changeReactionOverrides = (next: ReactionOverrides) => setReactionText(serializeReactionOverrides(next))
  const setConc = (partId: string, conc: number) => setSelected((s) => withConcOf(s, partId, recordFolders, conc))
  const setBackbone = (partId: string | null) => setSelected((s) => (partId === null ? s.map(({ backbone: _was, ...rest }) => rest) : withBackboneOf(s, partId, recordFolders)))
  const nameById = useMemo(() => new Map(selectedParts.map((p) => [p.id, p.name])), [selectedParts])
  const ringModel = useMemo(() => slotRingOf(system, state?.used ?? [], (id) => nameById.get(id) ?? id), [system, state, nameById])
  const order = useMemo(() => overhangOrder(system), [system])
  const reactionSettings = useMemo(() => reactionSettingsOf(system?.enzyme ?? '', reactionOverrides), [system, reactionOverrides])
  const reaction = useMemo(
    () => (state?.ring && reactionSettings ? reactionOfAssembly(state.ring, order, { backboneId, concOf }, reactionSettings) : null),
    [state, order, backboneId, concOf, reactionSettings],
  )
  const [sheetMessage, setSheetMessage] = useState('')

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [productName, setProductName] = useState(saved?.list.productName ?? '')
  const expand = (key: string) => setExpanded((s) => new Set(s).add(key))

  // What the Workspace saves, opens again and guards (workspace/toolDocuments.ts): this window as a document, read as it is on screen. A plasmid is saved as the full record the window works with.
  const recordById = useMemo(() => new Map([...(records ?? []), ...(heldRecords ?? [])].map((r) => [recordId(r), r])), [records, heldRecords])
  const plasmidsNow = () => savedPlasmidsOf(selected, recordFolders, (id) => recordById.get(id))
  // why this window cannot be saved now (it holds no plasmid), or null: the reason the top bar gives, on the Save button of the window
  const saveBlockedReason = goldenGateEmptyReason(plasmidsNow())
  useToolDocument(payload, {
    serialize: () => {
      if (!system) throw new Error('No overhang system is chosen.')
      return serializeGoldenGateDocument({ plasmids: plasmidsNow(), system, enzyme: enzyme ?? null, list: { annotateParts, productName, reaction: reactionText } })
    },
    snapshot: () => goldenGateSnapshotOf(plasmidsNow(), system, { annotateParts, productName, reaction: reactionText }),
    emptyReason: () => goldenGateEmptyReason(plasmidsNow()),
    suggestedBaseName: () => productName.trim() || null,
  })

  const searchRef = useRef<HTMLInputElement>(null)
  // Choosing a part ends that search: the field is emptied (the filter with it, both sides at once) and
  // takes the focus back, so the next part can be typed straight away.
  const add = (id: string) => {
    setSelected((s) => withChosen(s, id, recordFolders, !annotateParts))
    setQuery('')
    setDebounced('')
    searchRef.current?.focus()
  }
  // Enter in the search field adds the first row of the list that is not chosen yet, as a click on that row does (his wish, 01.12.2026), and the field is empty again for the next part (`add`). The list is
  // the one of the text as it is typed, not of the settled copy: Enter pressed at once after the last key acts on the whole text. An empty field adds nothing (its list is the whole folder), and neither
  // does a text that lists no row or only rows that are chosen: the text stays.
  const addFirstOfTypedText = () => {
    if (query.trim() === '') return
    const f = firstFragmentToAdd(groupsOfText(query), selectedIds)
    if (f) add(f.partId)
  }
  const remove = (id: string) => setSelected((s) => withoutChosen(s, id, recordFolders))
  // Clear throws away every chosen part: it asks first
  const clearAssembly = async () => {
    const n = selectedParts.length
    const ok = await confirm({ title: 'Clear assembly', message: `Remove ${n === 1 ? 'the part' : `all ${n} parts`} from the assembly?`, confirmLabel: 'Clear', danger: true })
    if (!ok) return
    // what the window holds is taken out; the setting of the user stays as it is, independent of Clear (his decision of 29.11.2026)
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
    const product = productOf(state.ring, label, name, unmarkedIds)
    // the product opens with the enzyme of the system ticked: its cut sites are shown at once (30.11.2026)
    onOpenFile(`${name}.gb`, genbankTextOfRebuilt({ ...product }), { enzymes: enzyme ? [enzyme.name] : [] })
  }

  // a new system opens its editor in rename mode with the proposed name selected (SystemEditor.tsx, a project rule)
  const startNew = () => setEditing(newSystemDraft(systems, system?.enzyme))
  const startEdit = () => {
    if (system) setEditing({ ...system })
  }

  if (!folderSet.supported) return <div style={{ ...toolBody, ...toolMuted }}>This build does not support folder selection.</div>

  // Clear throws away the settings of the reaction too? No: they are the user's, as "Annotate parts" is, and stay; "Restore defaults" in their panel takes them back, after asking
  const restoreReactionDefaults = async () => {
    const ok = await confirm({ title: 'Restore defaults', message: 'Restore the default settings of the reaction?', confirmLabel: 'Restore', danger: true })
    if (ok) setReactionText('')
  }
  // the sheet is a new file, named after the product: "<name> pipetting sheet.xlsx"
  const saveSheet = () => {
    if (!state?.ring || !reaction || !reactionSettings) return
    const fallback = `Assembly of ${state.ring.placements.length} parts`
    const bytes = digestionLigationWorkbook({ title: productName.trim() || fallback, calc: reaction.calc, settings: reactionSettings })
    void saveBytes({ bytes, fileName: `${productFileName(productName, fallback)} pipetting sheet.xlsx`, extension: 'xlsx', mime: XLSX_MIME }, setSheetMessage)
  }
  // a click on an empty slot of the ring: the list on the left shows the fragments that start at its overhang
  const slotClicked = (s: RingSegment) => {
    if (s.kind !== 'empty') return
    const seq = ringModel.junctions[s.from].seq
    setQuery(seq)
    setDebounced(seq)
  }

  const statusLine = state && (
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
  )
  const sitesNote = state?.ring && state.ring.sites > 0 && (
    <div style={toolNote}>
      {state.ring.sites} {enzyme?.name} site{state.ring.sites === 1 ? '' : 's'} remain in the ring: the reaction cuts it again.
    </div>
  )
  const partNotes = state?.notes.map((n) => (
    <div key={n.partId} style={toolNote}>
      {n.partName}: {n.text}
    </div>
  ))
  const gapBlocks =
    state && !state.ring
      ? gaps.map((g) => {
          const key = `gap|${g.from}|${g.to}`
          return (
            <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                Missing: {label(g.from)} to {label(g.to)}
              </div>
              <CandidateChips candidates={g.candidates} all={expanded.has(key)} onAdd={add} onMore={() => expand(key)} />
            </div>
          )
        })
      : null
  const endBlocks =
    state && !state.ring
      ? ends.map((e) => {
          const key = `end|${e.side}|${e.overhang}`
          return (
            <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                {e.side === 'after' ? 'After' : 'Before'} {label(e.overhang)}
              </div>
              <CandidateChips candidates={e.candidates} all={expanded.has(key)} onAdd={add} onMore={() => expand(key)} />
            </div>
          )
        })
      : null
  const assemblyTable =
    state &&
    assemblyRows.length > 0 && (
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
                <td style={toolTd}>
                  {r.name}
                  {/* the same switch as the block of a design and the part of Custom cloning (issue #219): whether the product gets a feature named after this plasmid; the annotations of the plasmid stay either way */}
                  <label title={ANNOTATE_PART_TOOLTIP_GOLDEN_GATE} style={{ ...toolMuted, display: 'block', fontSize: 11 }}>
                    <AnnotateSwitch thing="part" checked={!unmarkedIds.has(r.id)} onChange={(on) => setSelected((s) => withMarkingOf(s, r.id, recordFolders, !on))} />
                  </label>
                </td>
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
    )

  return (
    <div style={toolRoot}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span style={toolMuted}>System</span>
        <select
          className="bp3-input bp3-small"
          style={{ width: 170 }}
          value={system?.id ?? ''}
          onChange={(e) => {
            setSavedSystem(null)
            setSelectedSystemId(e.target.value)
          }}
        >
          {systemRows.map((s) => (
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
            setSavedSystem(null)
            setEditing(null)
          }}
          onDuplicate={(s) => setEditing(copyOfSystem(s))}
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
            setSavedSystem(null)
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
              {/* the one folder button of the app (data-link look, blue because the folder is the next required step: a project rule); the folder of this window is a set of its own, so it is not the "plasmid folder" (his word, 30.11.2026) */}
              <ChooseFolderButton what="kit folder" onChoose={() => void folderSet.addFolder()} title="The folder with the plasmids of this system; subfolders are included" />
            </div>
          )}
          {folderSet.folders.length > 0 && (
            <>
          <div className={`bp3-input-group bp3-small ${nextFieldClass(searchIsTheNextStep(selected.length, query))}`}>
            <span className="bp3-icon bp3-icon-search app-next-field__glyph" />
            <input className="bp3-input bp3-small app-next-field__input" style={{ width: '100%' }} placeholder="Plasmid, feature or overhang" title={`A plus sign combines features of one plasmid, e.g. "${COMBINED_FEATURE_EXAMPLE}". Enter adds the first row of the list.`} ref={searchRef} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); addFirstOfTypedText() } }} />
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
                  const chosen = chosenMemberOf(g, selectedIds)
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
          {/* the title row with the buttons that carry the product out of the window stays in view while the assembly scrolls under it (30.11.2026) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...toolStickyBar() }}>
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
            {/* blue only while it can act: the ring is closed (UI prototype R61: the blue moves from the folder, through the choice of parts, to the product) */}
            <button type="button" className={opensAMap(stepButton(productOk))} disabled={!productOk} title={productReason ?? undefined} onClick={openProduct}>
              Open product
            </button>
            {/* Save is a button of the window, not only of the top bar (his wish of 01.12.2026: a new user does not know that an assembly can be saved); after the button that carries the product out, before the setting (his order) */}
            <SaveWindowButton what="assembly" blockedReason={saveBlockedReason} />
            {/* One button for the name annotation of every chosen part, beside the product it changes (his wish of 29.11.2026); with no part it shows the setting the next part follows */}
            <AnnotateAllButton
              thing="parts"
              state={annotateStateOf(unmarkedFlagsOfChosen(selected), annotateParts)}
              onSet={(on) => {
                setAnnotateParts(on)
                setSelected((s) => withAllMarkingOf(s, !on))
              }}
            />
          </div>

          {/* The ring of the slots beside what the window says about the assembly: the status, what is missing and what fills it. Where nothing is chosen, the empty ring and the sentence that says what to do (P11:
              normal contrast, not a muted note; a project rule) */}
          <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start' }}>
            {ringModel.slotCount >= 2 && <SlotRing model={ringModel} size={230} onSegment={slotClicked} />}
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {!state && <div style={{ fontSize: 13 }}>{noAssemblyMessage(selectedParts.length)}</div>}
              {statusLine}
              {sitesNote}
              {partNotes}
              {gapBlocks}
              {endBlocks}
            </div>
          </div>
          {assemblyTable}
          {state?.ring && (
            <ReactionPanel
              reaction={reaction}
              enzymeName={system?.enzyme ?? ''}
              overrides={reactionOverrides}
              onOverrides={changeReactionOverrides}
              onRestoreDefaults={() => void restoreReactionDefaults()}
              onConc={setConc}
              onBackbone={setBackbone}
              onSave={saveSheet}
              saveMessage={sheetMessage}
            />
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
          {/* what the fragment holds, beside the plasmid name (P11): the first-time user chooses among names such as "019 (pGGC015)" without knowing what they are; the tooltip keeps the full list */}
          {chipContent(g.first) && (
            <span style={{ color: CHROME_MUTED, marginLeft: 6, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', verticalAlign: 'bottom' }}>{chipContent(g.first)}</span>
          )}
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
