// The Custom cloning window. Left: the parts collected from the maps (right-click a selection or a feature: Add to assembly), in the order
// they sit in the finished circle, each with the junction the plan chose after it. Right: the plan for the chosen chemistry, Type IIS,
// Gibson or both: whether the simulation gives the construct, the steps, the oligos to order, the PCRs. The plan is recomputed whenever the
// parts or the options change; nothing here is a verdict about the bench, it is what the simulation says about the sequence.
//
// Everything that already exists elsewhere in the app is used, not rebuilt: the oligo tables (existing oligos at the ends of a part are found
// in them and used as they are; the oligos of a plan are put back into them), the PCR check (each PCR of the plan opens there with its
// primers and template), the virtual gel, the matcher of the Annotate primers route (the product carries the plan's oligos as primers),
// and the enzyme naming with the kit number.
import { useEffect, useMemo, useState } from 'react'
import { useOligoTables } from '../../io/useOligoTables'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { ASSEMBLY_PARTS_CHANGED_EVENT, getAssemblyParts, type AssemblyPart } from './assemblyParts'
import type { Chemistry } from './planCloning'
import type { CloningPlanJob, PlanOutcome } from './cloningPlanJob'
import { useCloningPlan } from './useCloningPlan'
import { OLD_PLAN_OPACITY, PLANNING_NOTE_TEXT, PLANNING_SHOWN_AFTER_MS, useShownAfterDelay } from './planningDisplay'
import { applyPrimerNames, defaultPrimerNames, loadPrimerNames, withPrimerName, type PrimerNames } from './primerNames'
import { isFailure, type CloningPart } from './cloningTypes'
import { findExistingOligos } from './existingOligos'
import { choicesByPart, choicesOfPartsThatStay, junctionKey, pinsByIndex, planIsOfThisList } from './cloningViewModel'
import EnzymeChoice, { allCandidateEnzymes, loadEnzymeChoice, saveEnzymeChoice } from './EnzymeChoice'
import { enzymesOf, type EnzymeChoiceValue } from './enzymeChoiceModel'
import PartsColumn from './PartsColumn'
import PlanResult from './PlanResult'
import WipBadge from '../../ui/WipBadge'
import { moduleInfoOf } from '../../workspace/moduleCatalog'

function useAssemblyParts(): AssemblyPart[] {
  const [parts, setParts] = useState(getAssemblyParts)
  useEffect(() => {
    const refresh = () => setParts([...getAssemblyParts()])
    window.addEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, refresh)
  }, [])
  return parts
}

/** How many of the planners' detail lines a failure shows before the rest is behind "Show all". */
const FAILURE_DETAILS_SHOWN = 4

const METHODS: { id: Chemistry; label: string }[] = [
  { id: 'typeIIS', label: 'Type IIS' },
  { id: 'gibson', label: 'Gibson' },
  { id: 'hybrid', label: 'Type IIS + Gibson' },
]

export default function CloningView({ api }: { api: ToolResultApi }) {
  const parts = useAssemblyParts()
  const tables = useOligoTables(true)
  const [chemistry, setChemistry] = useState<Chemistry>('typeIIS')
  const [stages, setStages] = useState<'auto' | 'single' | 'two-step' | 'one-pot'>('auto')
  // null = every candidate (nothing restricted), a list = the plan may use only these (issue #191)
  const [enzymeChoice, setEnzymeChoiceState] = useState<EnzymeChoiceValue>(loadEnzymeChoice)
  const candidates = useMemo(allCandidateEnzymes, [])
  const enzymes = enzymesOf(enzymeChoice, candidates)
  const [productName, setProductName] = useState('')
  // A choice belongs to the junction it was made for, the PAIR of neighbouring parts (cui1-04: after "Move P2 down" the overhang chosen for P1 | P2 was applied to P1 | P3): kept by junction, read by the part the junction follows.
  const [pinsOfJunctions, setPinsOfJunctions] = useState<Record<string, string>>({})
  // One pot: the enzyme fixed for a junction
  const [enzymePinsOfJunctions, setEnzymePinsOfJunctions] = useState<Record<string, string>>({})
  const pins = useMemo(() => choicesByPart(pinsOfJunctions, parts), [pinsOfJunctions, parts])
  const enzymePins = useMemo(() => choicesByPart(enzymePinsOfJunctions, parts), [enzymePinsOfJunctions, parts])
  const [showAllDetails, setShowAllDetails] = useState(false)
  const [primerNames, setPrimerNames] = useState<PrimerNames>(loadPrimerNames)
  const renamePrimer = (sequence: string, name: string) => setPrimerNames((old) => withPrimerName(old, sequence, name))

  const setEnzymeChoice = (next: EnzymeChoiceValue) => {
    setEnzymeChoiceState(next)
    saveEnzymeChoice(next)
  }
  // A chosen overhang belongs to a junction of this list: parts that are no longer in it take their choices with them (a junction between two parts that both stay is kept, also while one of them stands elsewhere).
  useEffect(() => {
    setPinsOfJunctions((old) => {
      const keep = choicesOfPartsThatStay(old, parts)
      return Object.keys(keep).length === Object.keys(old).length ? old : keep
    })
  }, [parts])
  useEffect(() => {
    setEnzymePinsOfJunctions((old) => {
      const keep = choicesOfPartsThatStay(old, parts)
      return Object.keys(keep).length === Object.keys(old).length ? old : keep
    })
  }, [parts])
  /** The key of the junction that follows the part `partId` in the list as it is now. */
  const junctionAfter = (partId: string): string | null => {
    const i = parts.findIndex((p) => p.id === partId)
    return i < 0 ? null : junctionKey(partId, parts[(i + 1) % parts.length].id)
  }
  const setEnzymePin = (partId: string, enzyme: string | null) =>
    setEnzymePinsOfJunctions((old) => {
      const key = junctionAfter(partId)
      if (!key) return old
      const next = { ...old }
      if (enzyme) next[key] = enzyme
      else delete next[key]
      return next
    })
  const setPin = (partId: string, overhang: string | null) =>
    setPinsOfJunctions((old) => {
      const key = junctionAfter(partId)
      if (!key) return old
      const next = { ...old }
      if (overhang) next[key] = overhang
      else delete next[key]
      return next
    })

  // The parts as the planners read them: each with the construct it was cut out of (its PCR template) and, where the oligo tables hold
  // an oligo that anneals at one of its ends, that oligo (used as the outer primer where the part ends a reaction).
  const planInput = useMemo<CloningPart[]>(() => {
    const oligos = tables.merged.oligos
    return parts.map((p) => {
      const base: CloningPart = { id: p.id, name: p.name, sequence: p.sequence, template: p.template }
      const ends = oligos.length ? findExistingOligos(base, oligos) : {}
      return { ...base, fixedForward: ends.forward?.sequence, fixedForwardName: ends.forward?.name, fixedReverse: ends.reverse?.sequence, fixedReverseName: ends.reverse?.name }
    })
  }, [parts, tables.merged.oligos])

  // What the planners are asked is only data, made here; the planning itself is NOT: it runs off the render path (useCloningPlan, in a worker), because for ten or
  // more AT-rich parts it takes seconds and used to freeze the whole app after every change. A job is made anew only when something it is made of changes.
  const noEnzyme = chemistry !== 'gibson' && !enzymes.length
  const job = useMemo<CloningPlanJob | null>(() => {
    if (parts.length < 2 || noEnzyme) return null
    const overhangs = pinsByIndex(parts, pins)
    const onePot = chemistry === 'typeIIS' && stages === 'one-pot'
    return {
      parts: planInput,
      options: {
        chemistry,
        typeIIS: { stages, enzymes, candidates: enzymeChoice === null, overhangs, junctionEnzymes: onePot ? pinsByIndex(parts, enzymePins) : undefined },
        gibson: { stages: stages === 'one-pot' ? 'auto' : stages },
        hybrid: { enzymes, overhangs },
      },
    }
  }, [planInput, parts, chemistry, stages, enzymes, enzymeChoice, pins, enzymePins, noEnzyme])
  // The plan on screen is the newest one that is done, with the parts and the input it was made from (until the plan of `job` lands, the one before it stays).
  const { plan: newest, planned, pending } = useCloningPlan(job, parts)
  // The plan of `job` still not there after the time a typical plan takes: the plan from before dimmed and a line above it (choice C, 25.11.2026; planningDisplay.ts).
  const planning = useShownAfterDelay(pending, PLANNING_SHOWN_AFTER_MS)
  const plan: PlanOutcome | null = parts.length < 2 ? null : noEnzyme ? { failed: true, reason: 'no enzyme is chosen: choose at least one Type IIS enzyme', details: [] } : newest
  const basePlan = plan && !isFailure(plan) ? plan : null
  // The oligos have names of their own where the user gave them: the plan is renamed ONCE and every view below reads the renamed plan.
  const okPlan = useMemo(() => (basePlan ? applyPrimerNames(basePlan, primerNames) : null), [basePlan, primerNames])
  const defaultNames = useMemo(() => (basePlan ? defaultPrimerNames(basePlan) : new Map<string, string>()), [basePlan])

  return (
    <div style={toolRoot}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Cloning method">
          {METHODS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={chemistry === m.id} className={`bp3-button bp3-small${chemistry === m.id ? ' bp3-intent-primary' : ''}`} onClick={() => setChemistry(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        {chemistry !== 'hybrid' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={toolMuted}>Enzymes</span>
            <EnzymeChoice
              value={enzymeChoice}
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
        {moduleInfoOf('tool:custom-cloning')?.wip && <WipBadge />}
      </div>

      <div style={{ ...toolBody, display: 'grid', gridTemplateColumns: 'minmax(340px, 400px) minmax(0, 1fr)', gap: 20, overflow: 'hidden' }}>
        {/* the junctions are told apart by the place of the part they follow: a plan that is still on screen from before a part was added, removed or moved is not shown there */}
        <PartsColumn parts={parts} plan={planIsOfThisList(planned?.meta, parts) ? okPlan : null} pins={pins} onPin={setPin} overhangsChoosable={chemistry !== 'gibson'} onePot={chemistry === 'typeIIS' && stages === 'one-pot' ? { enzymes, pins: enzymePins, onPin: setEnzymePin } : undefined} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
          {/* a plan that is still on its way after the time a typical plan takes: a muted line above and the plan from before dimmed (planningDisplay.ts) */}
          {planning && <div style={{ ...toolMuted, flex: 'none' }}>{PLANNING_NOTE_TEXT}</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 'none', opacity: planning ? OLD_PLAN_OPACITY : undefined }}>
            {parts.length === 1 && <div style={toolMuted}>At least two parts close into a circle.</div>}
            {plan && isFailure(plan) && (
              <div style={{ ...toolNote, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>No plan: {plan.reason}</div>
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
            {okPlan && <PlanResult plan={okPlan} input={planned?.job.parts ?? planInput} parts={planned?.meta ?? parts} api={api} tables={tables} productName={productName} setProductName={setProductName} defaultNames={defaultNames} onRenamePrimer={renamePrimer} />}
          </div>
        </div>
      </div>
    </div>
  )
}
