// The right column of the Custom cloning window: what the plan says and what to do with it. Read top to bottom it is the order of the work:
// does the simulation give the construct, what to run (the steps), what to order (the oligos), what each PCR makes (sizes, gel, PCR check).
// Nothing here is a verdict about the bench: it is what the simulation of every reaction found on the sequence.
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import type { useOligoTables } from '../../io/useOligoTables'
import { formatNumber } from '../../util/formatNumber'
import { storedKey } from '../../util/storedKey'
import type { PcrPayload } from '../pcr/PcrWorkbenchView'
import type { ToolResultApi } from '../toolTypes'
import { toolMuted, toolNote, toolStickyBar, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import type { AssemblyPart } from './assemblyParts'
import { useAssemblyList } from './useAssemblyList'
import { AnnotateAllButton } from '../../ui/AnnotateSwitch'
import { annotateStateOf } from '../../ui/annotateState'
import type { CloningPart, CloningPlan } from './cloningTypes'
import { productOfPlan } from './cloningProduct'
import { assemblyMapOfPlan } from './assemblyMap'
import { primersOfAmplicon } from './ampliconPrimers'
import JunctionLines from './JunctionLines'
import PlanSteps from './PlanSteps'
import PcrCheckSection from './PcrCheckSection'
import PcrSection from './PcrSection'
import { pcrCopyText, pcrRowsOfPlan } from './pcrTable'
import { addNewOligosToList, numberNewOligos, oligosOfPlan } from './oligoListActions'
import OligoListChooser, { useOwnOligoList } from './OligoListChooser'
import { OligoListsNotice } from '../../workspace/OligoListsStart'
import { oligoAddBlockedLine, oligoAddButtonCanAct, oligoListButtonsCanAct, oligoStepBlue, oligoStepLine, oligoStepOf } from './oligoStep'
import { stepButton } from '../../ui/nextStep'
import PrimerNameField from './PrimerNameField'
import OligoNameFromList from './OligoNameFromList'
import { existingOligoPurpose, findExistingOligoSource, isNamedByList, nameConflicts, oligosMissingFromList } from './primerNames'
import { productNameOf, bindingLengths, lowerTmOligos, oligoKey, pairedBases, tmGaps } from './cloningViewModel'
import { planTemplates } from './planTemplates'
import { enzymesOfPlan } from './planEnzymes'
import SaveWindowButton from '../../ui/SaveWindowButton'
import { opensAMap } from '../../ui/opensAMap'

const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
const iconButton = 'bp3-button bp3-minimal bp3-small'
// The actions that take the result OUT of this window stand in the title row of a section, next to the title (03.11.2026: they were minimal text buttons at the far edge and were not seen at all; that must
// not happen again, docs/SeqEditor_UX-Contract.md U15). Of them ONLY THE ONE NEXT REQUIRED STEP is blue and the blue moves (UI prototype R61; before, all were blue at once): to the list, Number
// oligos, Add to oligo tables, and, once every oligo is in the list, Open product (cloning/oligoStep.ts oligoStepBlue). Pinned by planResultActions.test.ts.
// The Oligos section can be folded (its table is the long part) and starts FOLDED (03.11.2026: folded by default); the choice is remembered. The buttons
// in its title row and the plan's warnings stay visible when it is folded. v2: the first key remembered an open section for whoever had opened it.
const OLIGOS_OPEN_KEY = 'seqeditor.customCloning.oligosOpen.v2'
const oligosOpenStore = storedKey(OLIGOS_OPEN_KEY)
const sectionTitle: CSSProperties = { fontWeight: 600 }
export default function PlanResult({
  plan,
  input,
  parts,
  api,
  tables,
  productName,
  listName,
  setProductName,
  defaultNames,
  listNames,
  onRenamePrimer,
  onChooseList,
  saveBlockedReason,
  overlapPins,
  onOverlapSide,
  overlapChoosable,
  inFamily,
  familyDone,
}: {
  plan: CloningPlan
  input: CloningPart[]
  parts: AssemblyPart[]
  api: ToolResultApi
  tables: ReturnType<typeof useOligoTables>
  productName: string
  /** The name the list carries (the design it was handed over from): the product's name where nothing was typed. */
  listName: string
  setProductName: (s: string) => void
  /** What the planners called each oligo, by sequence: what a name falls back to when it is cleared. */
  defaultNames: Map<string, string>
  /** The names the chosen list gives the oligos it holds, by bases (primerNames.ts): such an oligo is shown under the list's name, read-only, and the plan above is renamed by them already. */
  listNames: ReadonlyMap<string, string>
  /** Gives the oligo of this sequence a name of its own (an empty name takes it away). */
  onRenamePrimer: (sequence: string, name: string) => void
  /** The user chose an oligo list tile in this window: a window that came from a file names its oligos by the chosen list from then on (cloningDocument.ts namesOfWindow). */
  onChooseList?: () => void
  /** Why the window cannot be saved now (it holds no part), or null: the reason the top bar gives, on the Save button of the window. */
  saveBlockedReason?: string | null
  /** Gibson: the amplicon the user chose to carry the overlap of a junction, by the id of the part the junction follows; how to choose or release one; whether it can be chosen at all (JunctionLines.tsx). */
  overlapPins?: Record<string, string>
  onOverlapSide?: (partId: string, side: 'left' | 'right' | null) => void
  overlapChoosable?: boolean
  /** Where the window is a family: the numbering and the writing of the oligos act on the oligos of every member, so they belong to the page of the family (FamilyPage.tsx), and this page has no buttons for them. */
  inFamily?: boolean
  /** Where the window is a family: the family has nothing left to number or to write, which is when "Open product" is the next step. */
  familyDone?: boolean
}) {
  const list = useAssemblyList()
  const v = plan.verification
  // read from its store at every change of it (nothing stored: folded); the window keeps no copy of it
  const oligosOpen = useSyncExternalStore(oligosOpenStore.subscribe, oligosOpenStore.read) === '1'
  // The chosen oligo list, and how the buttons act on it: OligoListChooser.tsx (shared with the Design part of the PCR window)
  const { fileLists, chosen, chooseList, working, run } = useOwnOligoList(tables, 'Custom cloning')
  const toggleOligos = () => oligosOpenStore.write(oligosOpen ? '0' : '1')
  const name = productNameOf(productName, listName, parts.length)
  // The oligos as they are called outside this window: an existing oligo keeps its own name, one the user named keeps the name given, and one that
  // still has the planners' number carries the product's name in front ("Primer 1" alone would say nothing in an oligo table).
  const named = useMemo(() => oligosOfPlan(plan, name), [plan, name])
  // the clash is judged on the names the oligos get in the tables (`named`), the ones "Add to oligo tables" writes, and shown at the oligo that has it (same order as plan.primers)
  const conflicts = useMemo(() => nameConflicts(named, tables.merged.oligos), [named, tables.merged.oligos])
  const templates = useMemo(() => planTemplates(plan, input), [plan, input])
  // keyed by the direction and bases of an oligo, not by its name: two oligos may carry one name (cloningViewModel.ts oligoKey)
  const gaps = useMemo(() => tmGaps(plan), [plan])
  const binding = useMemo(() => bindingLengths(plan, templates), [plan, templates])
  const lowerTm = useMemo(() => lowerTmOligos(plan), [plan])
  const existingSources = useMemo(
    () => plan.primers.map((p) => (p.existing ? findExistingOligoSource(tables.merged.oligos, p.sequence, p.name) : undefined)),
    [plan.primers, tables.merged.oligos],
  )
  const renamedMissing = (i: number) =>
    !!plan.primers[i]?.existing && !tables.reading && existingSources[i] === undefined && plan.primers[i].name !== (defaultNames.get(plan.primers[i].sequence.toUpperCase()) ?? plan.primers[i].name)
  const newOligos = named.filter((o) => !o.existing)
  // Saved-file `existing` oligos not in any local table keep their name until edited; once renamed by the user they can be copied and added to the chosen table too (issue #239).
  const copyOrAddOligos = named.filter((o, i) => !o.existing || renamedMissing(i))
  // Where the window stands on the way Number oligos -> Add to oligo tables (oligoStep.ts): what blocks the two buttons is said beside the list tiles, not only after a click
  const unnamed = plan.primers.filter((p) => !p.existing && p.name === (defaultNames.get(p.sequence.toUpperCase()) ?? p.name)).length
  // the oligos written into the chosen list earlier (or by the last press of Add to oligo tables) are in it, although the plan still counts them as new: the list is asked by the bases
  const unwritten = oligosMissingFromList(copyOrAddOligos, chosen?.parse.oligos).length
  const step = oligoStepOf({ fileLists: fileLists.length, chosen: !!chosen, newOligos: copyOrAddOligos.length, unnamed, unwritten })
  const listButtonsAct = oligoListButtonsCanAct(step)
  const canAdd = oligoAddButtonCanAct(step)
  const blue = oligoStepBlue(step)
  // why the two buttons are blocked, or why there is nothing left for them: beside the list tiles and as the tooltip of both buttons
  const stepLine = oligoStepLine(step, { newOligos: newOligos.length, listName: chosen?.name, subject: 'plan' })
  const addLine = oligoAddBlockedLine(step, { newOligos: copyOrAddOligos.length, listName: chosen?.name, subject: 'plan' })

  const copyOligos = async () => {
    try {
      await navigator.clipboard.writeText(copyOrAddOligos.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
      window.toastr?.success(`${copyOrAddOligos.length} ${copyOrAddOligos.length === 1 ? 'oligo' : 'oligos'} copied.`, 'Custom cloning')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
    }
  }
  // issue #251: copy EVERY oligo needed for the assembly (existing + new) when the plan mixes both or uses only existing oligos
  const copyAllOligos = async () => {
    try {
      await navigator.clipboard.writeText(named.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
      window.toastr?.success(`${named.length} ${named.length === 1 ? 'oligo' : 'oligos'} copied.`, 'Custom cloning')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
    }
  }
  const hasExistingOligos = named.length > copyOrAddOligos.length
  // the PCRs as one table (pcrTable.ts), and the same rows as text for a spreadsheet: one line per PCR, the oligos under the names they get in the oligo tables
  const pcrRows = useMemo(() => pcrRowsOfPlan(plan, parts), [plan, parts])
  const copyPcrTable = async () => {
    try {
      await navigator.clipboard.writeText(pcrCopyText(plan, pcrRows, named))
      window.toastr?.success(`${pcrRows.length} ${pcrRows.length === 1 ? 'PCR' : 'PCRs'} copied.`, 'Custom cloning')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
    }
  }
  // What the two buttons do is in oligoListActions.ts (it runs without this view, so it is tested end to end); here they are only pressed and their sentence is shown.
  // THE FILE IS THE TRUTH: both read the chosen list's file again before they decide anything from it.
  const numberOligos = () => run(() => numberNewOligos({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos, rename: onRenamePrimer }))
  const addToTables = () => run(() => addNewOligosToList({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos: copyOrAddOligos }))
  const openProduct = () => {
    // both maps open with the enzymes of the plan ticked: their cut sites are shown at once (30.11.2026)
    api.openFile(`${name}.gb`, genbankTextOfRebuilt({ ...productOfPlan(plan, name, named, parts) }), { enzymes: enzymesOfPlan(plan) })
  }
  const openAssemblyMap = () => {
    api.openFile(`${name} assembly map.gb`, genbankTextOfRebuilt({ ...assemblyMapOfPlan(plan, `${name} assembly map`, parts) }), { enzymes: enzymesOfPlan(plan) })
  }
  // One PCR of the plan: its template (the source construct, or what an earlier reaction made) and its two primers, for the PCR check below the table and for the PCR window.
  const pcrOf = (a: CloningPlan['amplicons'][number]) => {
    const t = templates.get(a.moleculeId)
    if (!t) return null
    const ends = primersOfAmplicon(plan, a)
    return { template: t, primers: [ends.forward, ends.reverse].map((p, k) => ({ name: a.primers[k], sequence: p?.sequence ?? '' })) }
  }
  const openPcrWindow = (a: CloningPlan['amplicons'][number]) => {
    const pcr = pcrOf(a)
    if (!pcr) return
    const payload: PcrPayload = { sequence: pcr.template.seq, circular: pcr.template.circular, docTitle: a.template, initialPrimers: pcr.primers }
    api.openToolResult('pcr', payload, `PCR check: ${a.name}`)
  }
  // The PCR check is appended below the PCRs table, in this window (30.11.2026: a scroll, not a change of window); one section per PCR, in the order they were asked for. A plan with other PCRs (what each makes, not
  // what its oligos are called: the rename of an oligo changes no PCR) is another plan: the sections go.
  const [checks, setChecks] = useState<number[]>([])
  const pcrKey = useMemo(() => plan.amplicons.map((a) => `${a.moleculeId}:${a.sequence}`).join('|'), [plan.amplicons])
  useEffect(() => setChecks([]), [pcrKey])
  const openChecks = useMemo(
    () =>
      checks.flatMap((index) => {
        const a = plan.amplicons[index]
        const pcr = a && pcrOf(a)
        return a && pcr ? [{ index, a, pcr }] : []
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pcrOf reads the plan and the templates, which are in the list
    [checks, plan, templates],
  )
  const lanes = useMemo(() => plan.amplicons.map((a) => ({ label: a.name, fragments: [a.length] })), [plan.amplicons])
  const gelLen = Math.max(0, ...plan.amplicons.map((a) => a.length))

  return (
    <>
      {/* the verdict and the buttons that carry the product out of the window stay in view while the plan scrolls under them (30.11.2026) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, ...toolStickyBar() }}>
        <span className={`bp3-icon bp3-icon-${v.circleEqualsTarget ? 'tick-circle' : 'warning-sign'}`} style={{ color: v.circleEqualsTarget ? '#6fcf97' : '#e4a15c' }} />
        <span style={{ fontWeight: 600, color: v.circleEqualsTarget ? undefined : '#e4a15c' }}>
          {v.circleEqualsTarget ? `Simulated product equals the construct (${formatNumber(v.productLength ?? 0)} bp)` : 'Simulated product differs from the construct'}
        </span>
        <span style={{ flex: 1 }} />
        <input className="bp3-input bp3-small" aria-label="Product name" placeholder={listName || 'Product name'} style={{ width: 160 }} value={productName} onChange={(e) => setProductName(e.target.value)} />
        <button type="button" className={opensAMap(stepButton((inFamily ? !!familyDone : blue.done) && v.circleEqualsTarget))} disabled={!v.circleEqualsTarget} onClick={openProduct}>
          Open product
        </button>
        {/* Save is a button of the window, not only of the top bar (his wish of 01.12.2026): after the button that carries the product out, before the setting (his order) */}
        <SaveWindowButton what="assembly" blockedReason={saveBlockedReason} />
        {/* One button for the name annotation of every part, beside the product it changes (his wish of 29.11.2026); the switch of a single part in the parts list is the exception. A plan has two parts at least. */}
        <AnnotateAllButton thing="parts" state={annotateStateOf(parts.map((p) => !!p.unmarked), true)} onSet={(on) => list.setAnnotateAll(on)} />
        <button type="button" className={opensAMap('bp3-button bp3-small')} onClick={openAssemblyMap} title="Every PCR product in full with its primers, one after the other, separated by N">
          Open assembly map
        </button>
      </div>
      {v.problems.length > 0 && (
        <div style={{ ...toolNote, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {v.problems.map((p, i) => (
            <div key={i}>{p}</div>
          ))}
        </div>
      )}

      <section>
        <div style={{ ...sectionTitle, marginBottom: 4 }}>Steps</div>
        <PlanSteps plan={plan} parts={parts} />
      </section>

      <section>
        <div style={{ ...sectionTitle, marginBottom: 4 }}>Junctions</div>
        <JunctionLines plan={plan} binding={binding} listNames={listNames} onRenamePrimer={onRenamePrimer} parts={parts} overlapPins={overlapPins} onOverlapSide={onOverlapSide} overlapChoosable={overlapChoosable} />
      </section>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <button type="button" className={iconButton} aria-expanded={oligosOpen} aria-label={oligosOpen ? 'Fold the oligo table' : 'Unfold the oligo table'} onClick={toggleOligos}>
            <span className={`bp3-icon bp3-icon-chevron-${oligosOpen ? 'down' : 'right'}`} />
            <span style={sectionTitle}>Oligos</span>
          </button>
          <span style={toolMuted}>{plan.primers.length}</span>
          {/* The three actions stand NEXT TO the title, not at the far edge of a wide window, where they went unseen (03.11.2026). In a family they act on the oligos of every member and stand on the page of the family. */}
          {!inFamily && (
            <>
              <button type="button" className={stepButton(blue.number)} onClick={numberOligos} disabled={!listButtonsAct || working} title={stepLine ?? undefined}>
                Number oligos
              </button>
              {copyOrAddOligos.length > 0 && (
                <button type="button" className={stepButton(false)} onClick={() => void copyOligos()} title="Copy new oligos (name and sequence)">
                  {hasExistingOligos ? 'Copy new' : 'Copy'}
                </button>
              )}
              {hasExistingOligos && (
                <button type="button" className={stepButton(false)} onClick={() => void copyAllOligos()} title="Copy all oligos needed for this assembly, including existing ones (name and sequence)">
                  Copy all
                </button>
              )}
              <button type="button" className={stepButton(blue.add)} onClick={addToTables} disabled={!canAdd || working} title={addLine ?? undefined}>
                Add to oligo tables
              </button>
            </>
          )}
        </div>
        {!inFamily && (
          <>
            <OligoListChooser tables={tables} fileLists={fileLists} chosen={chosen} chooseList={(tileName) => {
                onChooseList?.()
                chooseList(tileName)
              }} standalone step={step} line={stepLine} />
            <OligoListsNotice api={tables} />
          </>
        )}
        {oligosOpen && (
        <table style={toolTable}>
          <thead>
            <tr>
              <th style={toolTh}>Oligo</th>
              <th style={toolTh}>Sequence, 5′ to 3′</th>
              <th style={{ ...toolTh, textAlign: 'right' }}>nt</th>
              <th style={{ ...toolTh, textAlign: 'right' }}>Tm</th>
              <th style={{ ...toolTh, textAlign: 'right' }} title="G/C in the annealing part, and in its last five nt">
                G/C
              </th>
            </tr>
          </thead>
          <tbody>
            {plan.primers.map((p, at) => {
              const source = existingSources[at]
              const existingLocal = p.existing && (tables.reading || source !== undefined)
              return (
              <tr key={p.sequence}>
                <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  {existingLocal ? (
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                  ) : isNamedByList(p.sequence, listNames) ? (
                    <OligoNameFromList name={p.name} listName={chosen?.name} />
                  ) : (
                    <PrimerNameField value={p.name} placeholder={defaultNames.get(p.sequence.toUpperCase()) ?? p.name} conflict={conflicts.get(named[at].name)} onCommit={(n) => onRenamePrimer(p.sequence, n)} />
                  )}
                  <div style={{ ...toolMuted, fontSize: 11 }}>{p.existing ? existingOligoPurpose(p.purpose, source, tables.reading) : p.purpose}</div>
                </td>
                <td style={{ ...toolTd, ...mono, overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  {p.sequence.slice(0, p.sequence.length - pairedBases(binding, p))}
                  <span style={{ fontWeight: 700 }} title="These bases pair with the template">
                    {p.sequence.slice(p.sequence.length - pairedBases(binding, p))}
                  </span>
                </td>
                <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top' }}>{p.sequence.length}</td>
                <td
                  style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top', color: lowerTm.has(oligoKey(p)) ? '#e4a15c' : undefined }}
                  title={lowerTm.has(oligoKey(p)) ? `Tm of the annealing part; ${gaps.get(oligoKey(p))?.toFixed(1)} °C below its partner in the PCR` : 'Tm of the annealing part'}
                >
                  {p.tm === null ? '' : p.tm.toFixed(1)}
                </td>
                <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                  {p.annealingGc} ({p.clampGc})
                </td>
              </tr>
              )
            })}
          </tbody>
        </table>
        )}
        {plan.warnings.map((w, i) => (
          <div key={i} style={{ ...toolMuted, fontSize: 12 }}>
            {w}
          </div>
        ))}
      </section>

      <PcrSection
        rows={pcrRows}
        lanes={lanes}
        gelLength={gelLen}
        onCheck={(i) => setChecks((c) => (c.includes(i) ? c : [...c, i]))}
        onCopy={() => void copyPcrTable()}
      />

      {openChecks.map(({ index, a, pcr }) => (
        <PcrCheckSection
          key={`check-${index}`}
          title={`PCR check: ${a.name}`}
          sequence={pcr.template.seq}
          circular={pcr.template.circular}
          primers={pcr.primers}
          onClose={() => setChecks((c) => c.filter((x) => x !== index))}
          onOpenWindow={() => openPcrWindow(a)}
        />
      ))}
    </>
  )
}
