// The Custom cloning window. Left: the parts collected from the maps (right-click a selection or a feature: Add to Custom cloning), in the order
// they sit in the finished circle, each with the junction the plan chose after it. Right: the plan for the chosen chemistry, Type IIS,
// Gibson or both: whether the simulation gives the construct, the steps, the oligos to order, the PCRs. The plan is recomputed whenever the
// parts or the options change; nothing here is a verdict about the bench, it is what the simulation says about the sequence.
//
// Everything that already exists elsewhere in the app is used, not rebuilt: the oligo tables (existing oligos at the ends of a part are found
// in them and used as they are; the oligos of a plan are put back into them), the PCR check (each PCR of the plan opens there with its
// primers and template), the virtual gel, the matcher of the Annotate primers route (the product carries the plan's oligos as primers),
// and the enzyme naming with the kit number.
//
// A window is ONE construct until the button "Add family member" is pressed; then it is a FAMILY (cloningFamily.ts): the construct on screen is kept as a member and a copy of it becomes the next one. The window
// of the construct on screen is `MemberWindow`, which is the window as it always was and is mounted afresh from the document of the member that is chosen; `CloningView` around it holds the members, the strip
// of their rings, and the one registration of the window as a document (workspace/toolDocuments.ts) that does not end when another member is chosen.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useOligoTables } from '../../io/useOligoTables'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { toolBody, toolHeader, toolMuted, toolNote, toolRoot } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { assemblyListOfWindow, registerAssemblyWindow, type FamilyReplaceTarget } from './assemblyList'
import { partFrom, type AssemblyPart, type AssemblyPartInput } from './assemblyParts'
import { AssemblyListContext } from './useAssemblyList'
import { cloningDocumentOfPayload, cloningEmptyReason, listSeedOfPayload, cloningSnapshotOf, oligoNamesHeld, savedPlanOf, serializeCloningDocument, type CloningDocument, type CloningSteps } from './cloningDocument'
import { useRestoredPlan, useSavedChoices } from './useSavedChoices'
import { useToolDocument } from '../../workspace/useToolDocument'
import { useConfirm } from '../../workspace/confirmService'
import type { Chemistry } from './planCloning'
import type { CloningPlanJob, PlanOutcome } from './cloningPlanJob'
import type { CloningFamilyJob } from './cloningFamilyJob'
import { useFamilyReplaceTarget, useFamilyReport, useOligosLostToTheList, type FamilyHandle, type FamilyReport, type LiveHandle } from './cloningFamilyHandle'
import { useCloningPlan } from './useCloningPlan'
import { useFamilyPlan } from './useFamilyPlan'
import { OLD_PLAN_OPACITY, PLANNING_NOTE_TEXT, PLANNING_SHOWN_AFTER_MS, useShownAfterDelay } from './planningDisplay'
import { useRememberedPrimerNames } from '../pcr/useRememberedPrimerNames'
import { applyPrimerNames, defaultPrimerNames, findExistingOligo, listNamesByBases, ownPrimerName } from './primerNames'
import { oligosMissingFromList } from './primerNames'
import { useChosenOligoList } from './OligoListChooser'
import { isFailure, type CloningPart } from './cloningTypes'
import { effectiveRules, useRuleOverrides, withRuleOverrides } from './cloningRuleSettings'
import CloningSettings from './CloningSettings'
import { overlapPinsByIndex, pinsByIndex, planInputOf, planIsOfThisList, productNameOf, samePartsApartFromTheirMarking, withTheMarkingOf } from './cloningViewModel'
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
import { changedPartIds, documentOfFamily, familyMethodOf, familyOfDocument, familySnapshot, memberJobForOligos, withLive, withMemberAdded, withMemberChosen, withMemberRemoved, withMemberRenamed, withMethodForAll, withOligoNameGiven, type FamilyState, type LiveConstruct } from './cloningFamily'
import FamilyPage from './FamilyPage'
import FamilyStrip, { type FamilyStripMember, type FamilyView } from './FamilyStrip'
import { useFamilyOligoActions } from './useFamilyOligoActions'

/** How many of the planners' detail lines a failure shows before the rest is behind "Show all". */
const FAILURE_DETAILS_SHOWN = 4

const METHODS: { id: Chemistry; label: string }[] = [
  { id: 'typeIIS', label: 'Type IIS' },
  { id: 'gibson', label: 'Gibson' },
  { id: 'hybrid', label: 'Type IIS + Gibson' },
]

/** The same array for as long as its elements are the same objects (a job is asked for anew only when it changed). */
function useStableArray<T>(next: T[]): T[] {
  const held = useRef(next)
  if (held.current.length !== next.length || held.current.some((x, i) => !Object.is(x, next[i]))) held.current = next
  return held.current
}

/** What a member shown fresh starts from: its document, with no plan (the plan of a member depends on the others, so it is made anew) and with no family. */
const startOf = (doc: CloningDocument): CloningDocument => ({ ...doc, plan: null, family: undefined })

export default function CloningView({ api, payload }: { api: ToolResultApi; payload?: unknown }) {
  const confirm = useConfirm()
  // A window opened from a file (.seqcloning, cloningDocument.ts) starts from what the file holds. A window opened empty has no document.
  const fromFile = useMemo(() => cloningDocumentOfPayload(payload), [payload])
  // The list of parts is the window's own (assemblyList.ts, issue #242). The family keeps ONE list for the window: choosing another member puts its parts into it.
  const list = useMemo(() => assemblyListOfWindow(payload, listSeedOfPayload(payload)), [payload])
  const liveParts = useSyncExternalStore(list.subscribe, list.getParts)
  const [family, setFamily] = useState<FamilyState | null>(() => familyOfDocument(fromFile))
  // what the window of the construct on screen starts from: a key that makes it start afresh, and the document it starts from
  const [shown, setShown] = useState<{ key: string; saved: CloningDocument | undefined }>(() => {
    const first = familyOfDocument(fromFile)
    return first ? { key: `m:${first.activeId}`, saved: startOf(first.members.find((m) => m.id === first.activeId)!.doc) } : { key: 'single', saved: fromFile }
  })
  const live = useRef<LiveHandle | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [report, setReport] = useState<FamilyReport | null>(null)
  const [renameId, setRenameId] = useState<string | null>(null)
  // which page is on screen: the page of the construct, or the page of the family. A view, not a part of the document: a file opens on the page of the construct that was on screen.
  const [view, setView] = useState<FamilyView>('member')
  // the names given to oligos in this window, counted here: the window of a member starts again at 0 whenever it is mounted anew, which is no change of the file
  const [namesGiven, setNamesGiven] = useState(0)
  const methodRev = useRef(0)

  // Family-aware add and in-place replace (issue #256): while this window holds a family, right-click on any map or Search library's "Add to" menu lets the user pick WHICH family member to add to or replace in.
  const addMemberPart = (memberId: string, input: AssemblyPartInput): { memberName: string; fresh: AssemblyPart; count: number } | null => {
    if (!family) return null
    const targetMember = family.members.find((m) => m.id === memberId)
    if (!targetMember) return null
    if (memberId === family.activeId) {
      const fresh = list.add(input)
      setView('member')
      return { memberName: targetMember.name, fresh, count: list.getParts().length }
    }
    const c = capture()
    if (!c) return null
    const kept = withLive(family, c)
    const member = kept.members.find((m) => m.id === memberId)
    if (!member) return null
    const fresh = partFrom(input, member.doc.parts, member.doc.list.annotateParts)
    const nextParts = [...member.doc.parts, fresh]
    const updatedDoc: CloningDocument = { ...member.doc, parts: nextParts, plan: null }
    const nextFamily: FamilyState = {
      activeId: memberId,
      members: kept.members.map((m) => (m.id === memberId ? { ...m, doc: updatedDoc, job: null } : m)),
    }
    setFamily(nextFamily)
    setRenameId(null)
    setView('member')
    showMember(updatedDoc, memberId)
    return { memberName: member.name, fresh, count: nextParts.length }
  }

  const replaceMemberPart = (memberId: string, partId: string, input: AssemblyPartInput): { memberName: string; oldName: string; fresh: AssemblyPart } | null => {
    if (!family) return null
    const targetMember = family.members.find((m) => m.id === memberId)
    if (!targetMember) return null
    if (memberId === family.activeId) {
      const old = list.getParts().find((p) => p.id === partId)
      const fresh = list.replacePart(partId, input)
      if (!fresh) return null
      setView('member')
      return { memberName: targetMember.name, oldName: old?.name ?? 'part', fresh }
    }
    const c = capture()
    if (!c) return null
    const kept = withLive(family, c)
    const member = kept.members.find((m) => m.id === memberId)
    if (!member) return null
    const at = member.doc.parts.findIndex((p) => p.id === partId)
    if (at < 0) return null
    const oldName = member.doc.parts[at].name
    const others = member.doc.parts.filter((p) => p.id !== partId)
    const fresh = partFrom(input, others, member.doc.list.annotateParts)
    const nextParts = [...member.doc.parts]
    nextParts[at] = fresh
    const updatedDoc: CloningDocument = { ...member.doc, parts: nextParts, plan: null }
    const nextFamily: FamilyState = {
      activeId: memberId,
      members: kept.members.map((m) => (m.id === memberId ? { ...m, doc: updatedDoc, job: null } : m)),
    }
    setFamily(nextFamily)
    setRenameId(null)
    setView('member')
    showMember(updatedDoc, memberId)
    return { memberName: member.name, oldName, fresh }
  }

  const familyTargetRef = useRef<FamilyReplaceTarget>({
    getMembers: () => [],
    addToMember: () => null,
    replaceInMember: () => null,
  })
  familyTargetRef.current = {
    getMembers: () => (family ? family.members.map((m) => ({ id: m.id, name: m.name, parts: m.id === family.activeId ? list.getParts() : m.doc.parts })) : []),
    addToMember: addMemberPart,
    replaceInMember: replaceMemberPart,
  }
  useFamilyReplaceTarget(list, !!family, familyTargetRef)

  const setMethodAll = (method: Chemistry) => {
    if (!family) return
    const c = capture()
    if (!c) return
    const next = withMethodForAll(family, c, method)
    setFamily(next)
    const active = next.members.find((m) => m.id === next.activeId)!
    methodRev.current += 1
    setShown({ key: `m:${next.activeId}:${methodRev.current}`, saved: startOf(active.doc) })
  }

  /** The construct on screen, read from its window. */
  const capture = (withPlan = true): LiveConstruct | null => live.current?.capture(withPlan) ?? null
  const showMember = (doc: CloningDocument, id: string) => {
    // the list of the window holds the parts of the member that is shown, exactly as they were (ids included)
    list.restore(doc.parts, { name: doc.list.name, annotateParts: doc.list.annotateParts })
    setShown({ key: `m:${id}`, saved: startOf(doc) })
  }
  const add = () => {
    const c = capture()
    if (!c) return
    const next = withMemberAdded(family, c)
    setFamily(next)
    setRenameId(next.activeId)
    setView('member')
    // the copy is the construct on screen already (the list holds its parts); the window starts afresh from the document of the member that is made
    setShown({ key: `m:${next.activeId}`, saved: startOf(next.members.find((m) => m.id === next.activeId)!.doc) })
  }
  const choose = (id: string) => {
    if (!family) return
    // the tab of the construct that is on screen already, pressed from the page of the family: its page comes back as it was left
    if (id === family.activeId) {
      setView('member')
      return
    }
    const c = capture()
    if (!c) return
    const next = withMemberChosen(family, c, id)
    setFamily(next)
    setRenameId(null)
    setView('member')
    showMember(next.members.find((m) => m.id === id)!.doc, id)
  }
  const remove = async (id: string) => {
    const member = family?.members.find((m) => m.id === id)
    const c = capture()
    if (!family || !member || !c) return
    if (!(await confirm({ title: 'Remove family member', message: `Remove ${member.name} from the family?`, confirmLabel: 'Remove', danger: true }))) return
    const { family: next, show } = withMemberRemoved(family, c, id)
    setFamily(next)
    setRenameId(null)
    // the member on screen changes where it was the one taken out; where one construct is left, the window is a plain window again
    if (show.id !== family.activeId || !next) showMember(show.doc, show.id)
    if (!next) {
      setShown({ key: `single:${show.id}`, saved: startOf(show.doc) })
      setView('member')
    }
  }

  // What the Workspace saves, opens again and guards (workspace/toolDocuments.ts): this window as a document. ONE registration for the whole life of the window, whichever member is on screen: the construct on
  // screen is read from its window, the members that are not are what the family holds. A plan that is still on its way is waited for before the file is written.
  useToolDocument(
    payload,
    {
      serialize: () => {
        const c = capture()
        return serializeCloningDocument(c && family ? documentOfFamily(family, c) : (c?.doc ?? { parts: [], method: 'typeIIS', steps: 'auto', enzymes: null, overhangs: {}, junctionEnzymes: {}, list: { name: '', annotateParts: true, productName: '' }, oligoNames: {}, plan: null }))
      },
      snapshot: () => {
        const own = live.current?.snapshot() ?? null
        const c = own && family ? capture(false) : null
        return own && family && c ? familySnapshot(family, c, namesGiven) : own
      },
      // (a window that holds parts answers null, "nothing in the way": that null is the answer, not a missing one, so no `??` here)
      emptyReason: () => (live.current ? live.current.emptyReason() : 'The assembly contains no parts.'),
      suggestedBaseName: () => live.current?.suggestedBaseName() ?? null,
    },
    waiting,
  )

  const otherMembers = useStableArray(family ? family.members.filter((m) => m.id !== family.activeId) : [])
  const memberOrder = useMemo(() => (family ? family.members.map((m) => ({ id: m.id, name: m.name })) : []), [family])
  const lostListed = useOligosLostToTheList(family ? report : null)
  // the constructs as the tabs and the page of the family draw them: each with its parts as they are now (the construct on screen from its window, the others as they were put aside)
  const members = useMemo<FamilyStripMember[]>(() => {
    if (!family) return []
    const sized = (parts: readonly AssemblyPart[]) => parts.map((p) => ({ id: p.id, name: p.name, bp: p.sequence.length }))
    const heldParts = family.members.map((m) => (m.id === family.activeId ? liveParts : m.doc.parts))
    const changed = changedPartIds(heldParts.map((parts) => ({ doc: { parts } })))
    return family.members.map((m, i) => ({ id: m.id, name: m.name, parts: sized(heldParts[i]), changed: changed[i] }))
  }, [family, liveParts])
  // what the family needs, said on the page of the family
  const summary = useMemo(() => {
    if (!family) return null
    return report?.computing
      ? 'Planning the family'
      : report
        ? `${family.members.length} constructs, ${report.counts.family} oligos${report.counts.alone > report.counts.family ? `, ${report.counts.alone - report.counts.family} fewer than planned individually` : ''}${lostListed ? `; ${lostListed} oligo${lostListed === 1 ? '' : 's'} in the oligo list ${lostListed === 1 ? 'is' : 'are'} no longer used` : ''}`
        : null
  }, [family, report, lostListed])
  const strip = useMemo(() => {
    if (!family) return null
    return (
      <FamilyStrip
        members={members}
        activeId={family.activeId}
        view={view}
        familyNext={!!report && !report.computing && report.chainOpen}
        renameId={renameId}
        onChoose={choose}
        onShowFamily={() => setView('family')}
        onAdd={add}
        onRename={(id, name) => setFamily((f) => (f ? withMemberRenamed(f, id, name) : f))}
        onRemove={(id) => void remove(id)}
        onRenameDone={() => setRenameId(null)}
      />
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handlers read the newest state through the closures of the render that made them
  }, [family, members, view, renameId, report?.chainOpen, report?.computing])

  const familyMethod = family
    ? familyMethodOf(
        family.members.map((m) => (m.id === family.activeId ? { doc: { method: live.current?.capture(false).doc.method ?? m.doc.method } } : m)),
      )
    : undefined

  const handle: FamilyHandle = {
    strip,
    view,
    members,
    summary,
    otherMembers,
    memberOrder,
    activeMemberId: family?.activeId ?? null,
    onRenamePrimer: family
      ? (sequence, name) => {
          setNamesGiven((n) => n + 1)
          setFamily((f) => (f ? withOligoNameGiven(f, sequence, name) : f))
        }
      : undefined,
    live,
    onWaiting: setWaiting,
    onOutcome: setReport,
    onAddFamilyMember: family ? undefined : add,
    method: familyMethod,
    onSetMethodAll: family ? setMethodAll : undefined,
  }
  return <MemberWindow key={shown.key} api={api} payload={payload} saved={shown.saved} family={handle} />
}

function MemberWindow({ api, payload, saved, family }: { api: ToolResultApi; payload?: unknown; saved: CloningDocument | undefined; family: FamilyHandle }) {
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
  const { enzymeChoice, setEnzymeChoice, primerNames, listNames, renamePrimer: renamePrimerOfThisConstruct, chooseListHere, namesGiven, listChosenHere } = useSavedChoices(saved, {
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
  // a name given to an oligo is given to it in every member of the family (an oligo is its bases); in a window that is no family it is the rename of the window
  const renamePrimer = (sequence: string, name: string) => {
    renamePrimerOfThisConstruct(sequence, name)
    family.onRenamePrimer?.(sequence, name)
  }

  // The parts as the planners read them: each with the construct it was cut out of (its PCR template) and the oligos of the tables at its ends (cloningViewModel.ts planInputOf);
  // read from the list as it was planned for, so that turning the marking of a part on or off plans nothing again.
  const planInput = useMemo<CloningPart[]>(() => planInputOf(planParts, tables.merged.oligos), [planParts, tables.merged.oligos])

  // What the planners are asked is only data, made here; the planning itself is NOT: it runs off the render path (useCloningPlan, in a worker), because for ten or
  // more AT-rich parts it takes seconds and used to freeze the whole app after every change. A job is made anew only when something it is made of changes.
  const noEnzyme = chemistry !== 'gibson' && !enzymes.length
  // The limits and rules the planners work with are the settings of the person (cloningRuleSettings.ts, the panel behind the button Settings): they go into every plan the window asks for, and a change of them plans anew
  const ruleOverrides = useRuleOverrides()
  const rules = useMemo(() => effectiveRules(ruleOverrides), [ruleOverrides])
  const asked = useMemo<CloningPlanJob | null>(() => {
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
  // A family: every member's job is refreshed against the live active oligo tables (so restoring a family or enabling an oligo table never leaves inactive members missing or blind to existing lab oligos).
  const activeOligos = tables.reading ? undefined : tables.merged.oligos
  const resolvedOthers = useMemo(() => {
    const out: { id: string; job: CloningPlanJob }[] = []
    for (const m of family.otherMembers) {
      const j = memberJobForOligos(m, activeOligos, { candidates, ruleOverrides })
      if (j) out.push({ id: m.id, job: j })
    }
    return out
  }, [family.otherMembers, activeOligos, candidates, ruleOverrides])
  const columns = useMemo(() => {
    const otherIds = resolvedOthers.map((x) => x.id)
    return family.memberOrder.map((m) => ({
      id: m.id,
      name: m.name,
      index: m.id === family.activeMemberId ? 0 : otherIds.includes(m.id) ? 1 + otherIds.indexOf(m.id) : -1,
    }))
  }, [family.memberOrder, family.activeMemberId, resolvedOthers])
  const familyJob = useMemo<CloningFamilyJob | null>(() => {
    if (!asked || !resolvedOthers.length || !family.activeMemberId) return null
    const placeOf = (id: string) => family.memberOrder.findIndex((m) => m.id === id)
    return {
      members: [asked, ...resolvedOthers.map((x) => x.job)],
      order: [placeOf(family.activeMemberId), ...resolvedOthers.map((x) => placeOf(x.id))],
    }
  }, [asked, resolvedOthers, family.activeMemberId, family.memberOrder])
  const job = familyJob ? null : asked
  // The plan a saved window came back with is the plan on screen as long as the window is asked what it was asked when the file was saved (cloningDocument.ts): the oligo tables and the enzyme library of
  // this PC may be others, and nothing is planned anew against them. Changing a part, the method, the steps, the enzymes or a choice makes the plan anew, as it always does.
  // (the parts as they were planned for: turning the marking of a part on or off asks the planners nothing new, so it does not end a restored plan either)
  const restoredPlan = useRestoredPlan(saved, { parts: planParts, method: chemistry, steps: stages, enzymeChoice, pins, enzymePins, overlapPins, rules: ruleOverrides })
  // The plan on screen is the newest one that is done, with the parts and the input it was made from (until the plan of `job` lands, the one before it stays).
  // (the plan a saved window came back with is not asked for in a family: the plan of a member depends on the others)
  const restored = familyJob ? undefined : restoredPlan
  const single = useCloningPlan(job, planParts, restored)
  const together = useFamilyPlan(familyJob, planParts)
  const { plan: newest, planned, pending } = familyJob ? together : single
  // the parts the plan was made for, with the switches of the parts list as they are now: the product that "Open product" writes follows the switch, the plan does not
  const productParts = useMemo(() => withTheMarkingOf(planned?.meta ?? planParts, parts), [planned?.meta, planParts, parts])
  // The plan of `job` still not there after the time a typical plan takes: the plan from before dimmed and a line above it (choice C, 25.11.2026; planningDisplay.ts).
  const planning = useShownAfterDelay(pending, PLANNING_SHOWN_AFTER_MS)
  const plan: PlanOutcome | null = parts.length < 2 ? null : noEnzyme && !restored?.answers ? { failed: true, reason: 'no enzyme is chosen: choose at least one Type IIS enzyme', details: [] } : newest
  const basePlan = plan && !isFailure(plan) ? plan : null
  // The oligos have names of their own where the user gave them: the plan is renamed ONCE and every view below reads the renamed plan.
  // Saved-file `existing` oligos that are not in any active table on this PC keep their saved name until edited, and accept user renames (issue #239).
  const okPlan = useMemo(() => (basePlan ? applyPrimerNames(basePlan, primerNames, listNames, activeOligos) : null), [basePlan, primerNames, listNames, activeOligos])
  const defaultNames = useMemo(() => (basePlan ? defaultPrimerNames(basePlan) : new Map<string, string>()), [basePlan])

  // What the Workspace saves, opens again and guards (workspace/toolDocuments.ts): this window as a document, read as it is on screen. A plan that is still on its way is waited for before the file is written
  // (`waiting`), so that the file never holds the plan of the parts as they were before the last change. The Workspace's registration is the holder's (CloningView): this window hands over how it is read.
  const waitingForPlan = pending && !restored?.answers
  const documentNow = (withPlan = true): CloningDocument => ({
    parts,
    method: chemistry,
    steps: stages,
    enzymes: enzymeChoice,
    overhangs: overhangChoices.byJunction,
    junctionEnzymes: enzymeChoices.byJunction,
    overlapSides: overlapChoices.byJunction,
    list: { name: listName, annotateParts, productName },
    // (the light reading, which the family's unsaved-changes comparison asks for at every render, needs neither the names nor the plan)
    oligoNames: withPlan ? oligoNamesHeld(newest, primerNames, listNames, familyJob ? primerNames : null, activeOligos) : {},
    plan: waitingForPlan || !withPlan ? null : savedPlanOf(planned, parts),
  })
  const snapshotNow = () =>
    cloningSnapshotOf({ parts, method: chemistry, steps: stages, enzymes: enzymeChoice, overhangs: overhangChoices.byJunction, junctionEnzymes: enzymeChoices.byJunction, overlapSides: overlapChoices.byJunction, list: { name: listName, annotateParts, productName }, oligoNamesGiven: namesGiven, listChosenHere })
  family.live.current = {
    capture: (withPlan = true) => ({ doc: documentNow(withPlan), job: asked }),
    snapshot: snapshotNow,
    emptyReason: () => cloningEmptyReason(parts),
    suggestedBaseName: () => productName.trim() || null,
  }
  // what the window knows and its holder does not: whether its plan is on its way, and what the plan of the family says
  // the oligos of the family as they are shown (the names given, the list's names), and what "Number oligos" and "Add to oligo tables" act on: every new oligo of the whole family
  const familyOligos = useMemo(
    () =>
      familyJob && together.family
        ? together.family.oligos.map((o) => {
            const tableHit = activeOligos ? findExistingOligo(activeOligos, o.sequence, o.name) : undefined
            const existing = o.existing || !!tableHit
            const heldLocally = !o.existing || !activeOligos || tableHit !== undefined
            const tableName = tableHit ? tableHit.name : (o.existing && heldLocally ? o.name : undefined)
            return { ...o, existing, shown: ownPrimerName(o.sequence, primerNames, listNames, tableName) || o.name }
          })
        : null,
    [familyJob, together.family, primerNames, listNames, activeOligos],
  )
  // the numbering and the writing of the oligos of the family: ONE state, read by the page of the family (the buttons) and by the page of a construct ("Open product" turns blue when nothing is left to do)
  const familyActions = useFamilyOligoActions(tables, familyOligos, productNameOf(productName, listName, parts.length), renamePrimer)
  const listedFamilyOligos = useMemo(() => {
    const news = (familyOligos ?? []).filter((o) => !o.existing)
    const missing = new Set(oligosMissingFromList(news, chosenList?.parse.oligos).map((o) => o.sequence))
    return news.filter((o) => !missing.has(o.sequence)).map((o) => o.sequence)
  }, [familyOligos, chosenList])
  useFamilyReport(family, waitingForPlan, familyJob, familyJob ? together.family : null, together.pending, listedFamilyOligos, familyActions.step !== 'done')
  // the notification that the window changed (a control that depends on it is not one poll behind); the registration itself is the holder's
  useToolDocument(null, { serialize: () => '', snapshot: snapshotNow, emptyReason: () => cloningEmptyReason(parts), suggestedBaseName: () => productName.trim() || null }, waitingForPlan)

  return (
    <AssemblyListContext.Provider value={list}>
    {/* a click or the focus in the window makes its list the one a map's "Add to Custom cloning" adds to */}
    <div style={toolRoot} onPointerDownCapture={() => list.touch()} onFocusCapture={() => list.touch()}>
      {/* the tabs of the family: a tab for every construct and the tab Family, the one on screen framed */}
      {family.strip && <div style={{ padding: '0 12px', flex: 'none' }}>{family.strip}</div>}

      {family.strip && family.view === 'family' ? (
        <FamilyPage members={family.members} columns={columns} rows={familyOligos} summary={family.summary} tables={tables} listNames={listNames} actions={familyActions} onRenamePrimer={renamePrimer} onChooseList={chooseListHere} method={family.method} onSetMethod={family.onSetMethodAll} />
      ) : (
      <>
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
        <PartsColumn parts={parts} plan={planIsOfThisList(planned?.meta, parts) ? okPlan : null} pins={pins} onPin={overhangChoices.set} overhangsChoosable={chemistry !== 'gibson'} overlapChoosable={chemistry === 'gibson'} overlapPins={overlapPins} onOverlapSide={overlapChoices.set} chemistry={chemistry} onePot={chemistry === 'typeIIS' && stages === 'one-pot' ? { enzymes, pins: enzymePins, onPin: enzymeChoices.set } : undefined} rules={rules} onOpenSource={openSource} onAddFamilyMember={family.onAddFamilyMember} />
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
            {okPlan && <PlanResult plan={okPlan} input={planned?.job.parts ?? planInput} parts={productParts} api={api} tables={tables} productName={productName} listName={listName} setProductName={setProductName} defaultNames={defaultNames} listNames={listNames} onRenamePrimer={renamePrimer} onChooseList={chooseListHere} saveBlockedReason={cloningEmptyReason(parts)} overlapChoosable={chemistry === 'gibson'} overlapPins={overlapPins} onOverlapSide={overlapChoices.set} inFamily={!!family.strip} familyDone={familyActions.blue.done} />}
          </div>
        </div>
        <JunctionConnector rootRef={gridRef} />
      </div>
      </>
      )}
    </div>
    </AssemblyListContext.Provider>
  )
}
