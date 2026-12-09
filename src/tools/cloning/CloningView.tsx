// The Custom cloning window. Left: the parts collected from the maps (right-click a selection or a feature: Add to Custom cloning), in the order
// they sit in the finished circle, each with the junction the plan chose after it. Right: the plan for the chosen chemistry, Type IIS,
// Gibson or both: whether the simulation gives the construct, the steps, the oligos to order, the PCRs. The plan is recomputed whenever the
// parts or the options change; nothing here is a verdict about the bench, it is what the simulation says about the sequence.
//
// Everything that already exists elsewhere in the app is used, not rebuilt: the oligo tables (existing oligos at the ends of a part are found
// in them and used as they are; the oligos of a plan are put back into them), the PCR check (each PCR of the plan opens there with its
// primers and template), the virtual gel, the matcher of the Annotate primers route (the product carries the plan's oligos as primers),
// and the enzyme naming with the kit number.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useOligoTables } from '../../io/useOligoTables'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { assemblyListOfWindow, registerAssemblyWindow } from './assemblyList'
import type { AssemblyPart } from './assemblyParts'
import { AssemblyListContext } from './useAssemblyList'
import { cloningDocumentOfPayload, cloningEmptyReason, listSeedOfPayload, cloningSnapshotOf, oligoNamesOfPlan, savedPlanOf, serializeCloningDocument, type CloningSteps } from './cloningDocument'
import { useRestoredPlan, useSavedChoices } from './useSavedChoices'
import { useToolDocument } from '../../workspace/useToolDocument'
import type { Chemistry } from './planCloning'
import type { CloningPlanJob, PlanOutcome } from './cloningPlanJob'
import { useCloningPlan } from './useCloningPlan'
import { OLD_PLAN_OPACITY, PLANNING_NOTE_TEXT, PLANNING_SHOWN_AFTER_MS, useShownAfterDelay } from './planningDisplay'
import { useRememberedPrimerNames } from '../pcr/useRememberedPrimerNames'
import { applyPrimerNames, defaultPrimerNames, listNamesByBases } from './primerNames'
import { useChosenOligoList } from './OligoListChooser'
import { isFailure, type CloningPart } from './cloningTypes'
import { effectiveRules, useRuleOverrides, withRuleOverrides } from './cloningRuleSettings'
import CloningSettings from './CloningSettings'
import { overlapPinsByIndex, pinsByIndex, planInputOf, planIsOfThisList, samePartsApartFromTheirMarking, withTheMarkingOf } from './cloningViewModel'
import { useJunctionChoices } from './useJunctionChoices'
import EnzymeChoice, { useEnzymeChoice, useOfferedEnzymes } from './EnzymeChoice'
import { candidateNames, enzymesOf } from './enzymeChoiceModel'
import JunctionConnector from './JunctionConnector'
import PartsColumn from './PartsColumn'
import { sourceToOpen } from './sourceToOpen'
import PlanResult from './PlanResult'
import WipBadge from '../../ui/WipBadge'
import { segmentButtonClass } from '../../ui/segmentButton'
import { stepButton } from '../../ui/nextStep'
import { OnePartSoFar } from './PartsEmptyState'

/** How many of the planners' detail lines a failure shows before the rest is behind "Show all". */
const FAILURE_DETAILS_SHOWN = 4

const METHODS: { id: Chemistry; label: string }[] = [
  { id: 'typeIIS', label: 'Type IIS' },
  { id: 'gibson', label: 'Gibson' },
  { id: 'hybrid', label: 'Type IIS + Gibson' },
]

export default function CloningView({ api, payload }: { api: ToolResultApi; payload?: unknown }) {
  // A window opened from a file (.seqcloning, cloningDocument.ts) starts from what the file holds. A window opened empty has no document.
  const saved = useMemo(() => cloningDocumentOfPayload(payload), [payload])
  // The list of parts is the window's own (assemblyList.ts, issue #242): what the file holds, what a design handed over, the remembered list for the first window, nothing for one opened beside another. A map's
  // "Add to Custom cloning" adds to the list of the window used last; the window reads its list there, with no copy of its own.
  const list = useMemo(() => assemblyListOfWindow(payload, listSeedOfPayload(payload)), [payload])
  useEffect(() => registerAssemblyWindow(list), [list])
  const parts = useSyncExternalStore(list.subscribe, list.getParts)
  // The switch "Annotate part" changes what the finished construct writes and nothing the planners are asked, so it must not plan again: the planners keep the list as it was until
  // something else about the parts changes. The product is given the switches as they are now (productParts below).
  const listPlannedFor = useRef(parts)
  // the frame of the line that joins the field of a seam on the ring to the field of its junction in the plan
  const gridRef = useRef<HTMLDivElement>(null)
  if (!samePartsApartFromTheirMarking(listPlannedFor.current, parts)) listPlannedFor.current = parts
  const planParts = listPlannedFor.current
  const tables = useOligoTables(true)
  // "Open in source construct": the construct a part was taken from, as the record that was kept with the part, with the part selected; one window per source
  const openSource = (part: AssemblyPart) => {
    const s = sourceToOpen(part)
    if (s) api.openExistingFile(new File([s.text], s.filename), { select: s.select, sourceKey: s.identity })
  }
  const [chemistry, setChemistry] = useState<Chemistry>(saved?.method ?? 'typeIIS')
  const [stages, setStages] = useState<CloningSteps>(saved?.steps ?? 'auto')
  // the enzymes the planners can use, read again whenever the enzyme set of the app changes (an enzyme made or taken away in the enzyme manager while the window is open)
  const offeredEnzymes = useOfferedEnzymes()
  const candidates = useMemo(() => candidateNames(offeredEnzymes), [offeredEnzymes])
  // null = every candidate (nothing restricted), a list = the plan may use only these (issue #191); remembered in a store of its own, which the window reads through the hook
  const [storedChoice, setStoredChoice] = useEnzymeChoice(offeredEnzymes)
  // the names the user gave the oligos live in one store (primerNames.ts), read through the subscription that the Design part of the PCR window uses: a name given there shows here
  const storedNames = useRememberedPrimerNames()
  // The list the user works in GIVES the names of the oligos it holds, by their bases (primerNames.ts): choosing another list re-labels the plan at once, and what is remembered is not touched.
  const { chosen: chosenList } = useChosenOligoList(tables)
  const chosenListNames = useMemo(() => listNamesByBases(chosenList?.parse.oligos), [chosenList])
  // A window opened from a file keeps the restriction and the names it was saved with, and writes nothing into the stores by opening: the names this PC remembers and the oligo list this PC has chosen rename nothing in
  // it until the user chooses an oligo list in the window (`chooseListHere`); a choice or a name given in the window is remembered as ever (useSavedChoices.ts, cloningDocument.ts namesOfWindow)
  const { enzymeChoice, setEnzymeChoice, primerNames, listNames, renamePrimer, chooseListHere, namesGiven, listChosenHere } = useSavedChoices(saved, {
    enzymeChoice: storedChoice,
    setEnzymeChoice: setStoredChoice,
    names: storedNames,
    listNames: chosenListNames,
  })
  const enzymes = enzymesOf(enzymeChoice, candidates)
  // The name the list carries (the design it was handed over from) is the default name of the product. A name typed in the field belongs to the list name it was typed under: the next hand-over, or a
  // Clear, takes it away (it does not hide the name of the next list), set while rendering and not by an effect, so that no render shows the old one. A window opened from a file starts with the name
  // typed in the window it was saved from, under the list name the file brought back (cloning list restore).
  const listName = useSyncExternalStore(list.subscribe, list.getName)
  const [typedName, setTypedName] = useState(() => ({ forList: listName, name: saved?.list.productName ?? '' }))
  if (typedName.forList !== listName) setTypedName({ forList: listName, name: '' })
  const productName = typedName.forList === listName ? typedName.name : ''
  const setProductName = (name: string) => setTypedName({ forList: listName, name })
  // the setting of the whole list "Annotate parts", read from its store (the button beside Open product sets it); the default of a part added later
  const annotateParts = useSyncExternalStore(list.subscribe, list.getAnnotate)
  // The overhang chosen for a junction, and in one pot the enzyme fixed for it: a choice belongs to the junction it was made for, the pair of neighbouring parts (useJunctionChoices.ts)
  const overhangChoices = useJunctionChoices(parts, saved?.overhangs)
  const enzymeChoices = useJunctionChoices(parts, saved?.junctionEnzymes)
  // Gibson: the amplicon whose primer carries the overlap of a junction (the mini switch of the junction, issue #241), kept the same way
  const overlapChoices = useJunctionChoices(parts, saved?.overlapSides)
  const pins = overhangChoices.byPart
  const enzymePins = enzymeChoices.byPart
  const overlapPins = overlapChoices.byPart
  const [showAllDetails, setShowAllDetails] = useState(false)

  // The parts as the planners read them: each with the construct it was cut out of (its PCR template) and the oligos of the tables at its ends (cloningViewModel.ts planInputOf);
  // read from the list as it was planned for, so that turning the marking of a part on or off plans nothing again.
  const planInput = useMemo<CloningPart[]>(() => planInputOf(planParts, tables.merged.oligos), [planParts, tables.merged.oligos])

  // What the planners are asked is only data, made here; the planning itself is NOT: it runs off the render path (useCloningPlan, in a worker), because for ten or
  // more AT-rich parts it takes seconds and used to freeze the whole app after every change. A job is made anew only when something it is made of changes.
  const noEnzyme = chemistry !== 'gibson' && !enzymes.length
  // The limits and rules the planners work with are the settings of the person (cloningRuleSettings.ts, the panel behind the button Settings): they go into every plan the window asks for, and a change of them plans anew
  const ruleOverrides = useRuleOverrides()
  const rules = useMemo(() => effectiveRules(ruleOverrides), [ruleOverrides])
  const job = useMemo<CloningPlanJob | null>(() => {
    if (planParts.length < 2 || noEnzyme) return null
    const overhangs = pinsByIndex(planParts, pins)
    const overlapOn = overlapPinsByIndex(planParts, overlapPins)
    const onePot = chemistry === 'typeIIS' && stages === 'one-pot'
    return {
      parts: planInput,
      options: withRuleOverrides(
        {
          chemistry,
          typeIIS: { stages, enzymes, candidates: enzymeChoice === null, overhangs, junctionEnzymes: onePot ? pinsByIndex(planParts, enzymePins) : undefined },
          gibson: { stages: stages === 'one-pot' ? 'auto' : stages, ...(chemistry === 'gibson' && Object.keys(overlapOn).length ? { overlapOn } : {}) },
          hybrid: { enzymes, overhangs },
        },
        ruleOverrides,
      ),
    }
  }, [planInput, planParts, chemistry, stages, enzymes, enzymeChoice, pins, enzymePins, overlapPins, noEnzyme, ruleOverrides])
  // The plan a saved window came back with is the plan on screen as long as the window is asked what it was asked when the file was saved (cloningDocument.ts): the oligo tables and the enzyme library of
  // this PC may be others, and nothing is planned anew against them. Changing a part, the method, the steps, the enzymes or a choice makes the plan anew, as it always does.
  // (the parts as they were planned for: turning the marking of a part on or off asks the planners nothing new, so it does not end a restored plan either)
  const restored = useRestoredPlan(saved, { parts: planParts, method: chemistry, steps: stages, enzymeChoice, pins, enzymePins, overlapPins, rules: ruleOverrides })
  // The plan on screen is the newest one that is done, with the parts and the input it was made from (until the plan of `job` lands, the one before it stays).
  const { plan: newest, planned, pending } = useCloningPlan(job, planParts, restored)
  // the parts the plan was made for, with the switches of the parts list as they are now: the product that "Open product" writes follows the switch, the plan does not
  const productParts = useMemo(() => withTheMarkingOf(planned?.meta ?? planParts, parts), [planned?.meta, planParts, parts])
  // The plan of `job` still not there after the time a typical plan takes: the plan from before dimmed and a line above it (choice C, 25.11.2026; planningDisplay.ts).
  const planning = useShownAfterDelay(pending, PLANNING_SHOWN_AFTER_MS)
  const plan: PlanOutcome | null = parts.length < 2 ? null : noEnzyme && !restored?.answers ? { failed: true, reason: 'no enzyme is chosen: choose at least one Type IIS enzyme', details: [] } : newest
  const basePlan = plan && !isFailure(plan) ? plan : null
  // The oligos have names of their own where the user gave them: the plan is renamed ONCE and every view below reads the renamed plan.
  const okPlan = useMemo(() => (basePlan ? applyPrimerNames(basePlan, primerNames, listNames) : null), [basePlan, primerNames, listNames])
  const defaultNames = useMemo(() => (basePlan ? defaultPrimerNames(basePlan) : new Map<string, string>()), [basePlan])

  // What the Workspace saves, opens again and guards (workspace/toolDocuments.ts): this window as a document, read as it is on screen. A plan that is still on its way is waited for before the file is written
  // (`waiting`), so that the file never holds the plan of the parts as they were before the last change.
  const waitingForPlan = pending && !restored?.answers
  useToolDocument(
    payload,
    {
      serialize: () =>
        serializeCloningDocument({
          parts,
          method: chemistry,
          steps: stages,
          enzymes: enzymeChoice,
          overhangs: overhangChoices.byJunction,
          junctionEnzymes: enzymeChoices.byJunction,
          overlapSides: overlapChoices.byJunction,
          list: { name: listName, annotateParts, productName },
          oligoNames: oligoNamesOfPlan(newest, primerNames, listNames),
          plan: waitingForPlan ? null : savedPlanOf(planned, parts),
        }),
      snapshot: () =>
        cloningSnapshotOf({ parts, method: chemistry, steps: stages, enzymes: enzymeChoice, overhangs: overhangChoices.byJunction, junctionEnzymes: enzymeChoices.byJunction, overlapSides: overlapChoices.byJunction, list: { name: listName, annotateParts, productName }, oligoNamesGiven: namesGiven, listChosenHere }),
      emptyReason: () => cloningEmptyReason(parts),
      suggestedBaseName: () => productName.trim() || null,
    },
    waitingForPlan,
  )

  return (
    <AssemblyListContext.Provider value={list}>
    {/* a click or the focus in the window makes its list the one a map's "Add to Custom cloning" adds to */}
    <div style={toolRoot} onPointerDownCapture={() => list.touch()} onFocusCapture={() => list.touch()}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Cloning method" data-tour="custom-method">
          {METHODS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={chemistry === m.id} className={segmentButtonClass(chemistry === m.id)} onClick={() => setChemistry(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        {chemistry !== 'hybrid' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }} data-tour="custom-steps">
            <span style={toolMuted}>Steps</span>
            <select className="bp3-input bp3-small" value={stages} onChange={(e) => setStages(e.target.value as typeof stages)}>
              <option value="auto">Automatic</option>
              <option value="single">One step</option>
              <option value="two-step">Two steps</option>
              {chemistry === 'typeIIS' && <option value="one-pot">One pot</option>}
            </select>
          </label>
        )}
        {chemistry !== 'gibson' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} data-tour="custom-enzymes">
            <span style={toolMuted}>Enzymes</span>
            <EnzymeChoice
              value={enzymeChoice}
              options={offeredEnzymes}
              candidates={candidates}
              onChange={setEnzymeChoice}
              title={
                okPlan && okPlan.enzymes.length
                  ? 'Recognition sites per part: ' + okPlan.enzymes.map((e) => `${enzymeNameWithKitNumber(e.enzyme)} ${e.sitesPerPart.join('/')}`).join(', ')
                  : undefined
              }
            />
          </div>
        )}
        <span style={{ flex: 1 }} />
        <CloningSettings />
        <WipBadge module="tool:custom-cloning" />
      </div>

      <div ref={gridRef} style={{ ...toolBody, position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(380px, 540px) minmax(0, 1fr)', gap: 20, overflow: 'hidden' }}>
        {/* the junctions are told apart by the place of the part they follow: a plan that is still on screen from before a part was added, removed or moved is not shown there */}
        <PartsColumn parts={parts} plan={planIsOfThisList(planned?.meta, parts) ? okPlan : null} pins={pins} onPin={overhangChoices.set} overhangsChoosable={chemistry !== 'gibson'} overlapChoosable={chemistry === 'gibson'} overlapPins={overlapPins} onOverlapSide={overlapChoices.set} chemistry={chemistry} onePot={chemistry === 'typeIIS' && stages === 'one-pot' ? { enzymes, pins: enzymePins, onPin: enzymeChoices.set } : undefined} rules={rules} onOpenSource={openSource} />
        <div data-plan-column="" style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
          {/* a plan that is still on its way after the time a typical plan takes: a muted line above and the plan from before dimmed (planningDisplay.ts) */}
          {planning && <div style={{ ...toolMuted, flex: 'none' }}>{PLANNING_NOTE_TEXT}</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 'none', opacity: planning ? OLD_PLAN_OPACITY : undefined }}>
            {parts.length === 1 && <OnePartSoFar />}
            {plan && isFailure(plan) && (
              <div style={{ ...toolNote, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>No plan: {plan.reason}</div>
                {/* a part that stops the plan can be made another way: the next step, at the place where the failure is told */}
                {plan.fixes?.length ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {plan.fixes.map((fix) => (
                      <button key={`${fix.partId}-${fix.madeBy}`} type="button" className={stepButton(true)} onClick={() => list.setMadeBy(fix.partId, fix.madeBy)}>
                        {fix.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {(showAllDetails ? plan.details : plan.details.slice(0, FAILURE_DETAILS_SHOWN)).map((d, i) => (
                  <div key={i} style={{ ...toolMuted, fontSize: 12 }}>
                    {d}
                  </div>
                ))}
                {plan.details.length > FAILURE_DETAILS_SHOWN && (
                  <div>
                    <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => setShowAllDetails((x) => !x)}>
                      {showAllDetails ? 'Show fewer' : `Show all ${plan.details.length}`}
                    </button>
                  </div>
                )}
              </div>
            )}
            {okPlan && <PlanResult plan={okPlan} input={planned?.job.parts ?? planInput} parts={productParts} api={api} tables={tables} productName={productName} listName={listName} setProductName={setProductName} defaultNames={defaultNames} listNames={listNames} onRenamePrimer={renamePrimer} onChooseList={chooseListHere} saveBlockedReason={cloningEmptyReason(parts)} overlapChoosable={chemistry === 'gibson'} overlapPins={overlapPins} onOverlapSide={overlapChoices.set} />}
          </div>
        </div>
        <JunctionConnector rootRef={gridRef} />
      </div>
    </div>
    </AssemblyListContext.Provider>
  )
}
