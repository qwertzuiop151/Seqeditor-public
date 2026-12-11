// The FAMILY of a Custom cloning window (09.12.2026): a series of constructs that is planned together, so that the primers of the parts that stay are the same oligos in every member (familyPlan.ts). The window
// starts as it always was; the button "Add family member" keeps the construct as it stands as a member and makes an exact copy of it, which becomes the next member and is the one the window shows; the copy is changed
// and the button pressed again. One window, always: nothing is collected from other windows afterwards.
//
// WHAT A MEMBER HOLDS: the window as a document (cloningDocument.ts: the parts, the choices, the names, the plan) and the question the planners are asked for it (`job`), kept while another member is the one on
// screen. The member on screen is read from the window itself (`LiveConstruct`), never from the state kept here, which is why every change of the family starts by putting the construct on screen back into its member.
//
// Pure: no React, no store.
import { hash53 } from '../../util/hash53'
import type { Oligo } from '../../io/oligoMatch'
import type { CloningSnapshot } from '../../workspace/describeChanges'
import { cloningSnapshotOf, extrasOfPlannedPart, savedJobOf, type CloningDocument, type CloningFamilyDocument, type SavedPlan } from './cloningDocument'
import type { CloningPlanJob } from './cloningPlanJob'
import { withRuleOverrides, type RuleOverrides } from './cloningRuleSettings'
import { choicesByPart, overlapPinsByIndex, pinsByIndex, planInputOf } from './cloningViewModel'
import { enzymesOf } from './enzymeChoiceModel'
import type { Chemistry } from './planCloning'
import type { PlanFailure } from './cloningTypes'
import { uniqueName } from './assemblyPartModel'
import { cleanPrimerName, primerKey } from './primerNames'

/** What the window gives of the construct it shows: its document as it is on screen, and what the planners are asked for it now (null: nothing to ask, fewer than two parts or no enzyme). */
export interface LiveConstruct {
  doc: CloningDocument
  job: CloningPlanJob | null
}

export interface FamilyMember {
  id: string
  name: string
  doc: CloningDocument
  job: CloningPlanJob | null
}

export interface FamilyState {
  members: FamilyMember[]
  activeId: string
}

/** The words every default name of a member starts with ("Construct 2"). */
export const MEMBER_NAME_WORD = 'Construct'

/** The default name of the next member: the least number that no member's name uses ("Construct 3"). */
export function nextMemberName(members: readonly { name: string }[]): string {
  const taken = new Set(members.map((m) => m.name))
  for (let n = members.length + 1; ; n++) if (!taken.has(`${MEMBER_NAME_WORD} ${n}`)) return `${MEMBER_NAME_WORD} ${n}`
}

/** The id of the next member: "m" and a number above the ids in use (an id is never used twice, so a member taken out and a member added after do not meet under one key). */
export function nextMemberId(members: readonly { id: string }[]): string {
  const highest = members.reduce((h, m) => Math.max(h, Number(m.id.replace(/\D/g, '')) || 0), 0)
  return `m${highest + 1}`
}

const memberOf = (state: FamilyState, id: string): FamilyMember => state.members.find((m) => m.id === id) ?? state.members[0]

/** The family with the construct on screen put back into the member it is (the others stay as they were). */
export function withLive(state: FamilyState, live: LiveConstruct): FamilyState {
  return { ...state, members: state.members.map((m) => (m.id === state.activeId ? { ...m, doc: live.doc, job: live.job } : m)) }
}

/**
 * The press of "Add family member": the construct on screen is kept as a member and an exact copy of it becomes the next member, the one the window shows. For a window that is no family yet (`state` null) the
 * construct on screen is the first member.
 */
export function withMemberAdded(state: FamilyState | null, live: LiveConstruct): FamilyState {
  const kept: FamilyState = state ? withLive(state, live) : { members: [{ id: 'm1', name: `${MEMBER_NAME_WORD} 1`, doc: live.doc, job: live.job }], activeId: 'm1' }
  const copy: FamilyMember = { id: nextMemberId(kept.members), name: nextMemberName(kept.members), doc: live.doc, job: live.job }
  return { members: [...kept.members, copy], activeId: copy.id }
}

/** Another member becomes the one the window shows: the construct on screen is kept in its member first. */
export function withMemberChosen(state: FamilyState, live: LiveConstruct, id: string): FamilyState {
  const kept = withLive(state, live)
  return kept.members.some((m) => m.id === id) ? { ...kept, activeId: id } : kept
}

/**
 * A member taken out. `family` is what is left, or null where one construct is left (the window is then no family any more); `show` is the member the window shows afterwards: the one it showed, or the one
 * before the member that was taken out where that was the one on screen.
 */
export function withMemberRemoved(state: FamilyState, live: LiveConstruct, id: string): { family: FamilyState | null; show: FamilyMember } {
  const kept = withLive(state, live)
  const at = kept.members.findIndex((m) => m.id === id)
  if (at < 0) return { family: kept, show: memberOf(kept, kept.activeId) }
  const members = kept.members.filter((m) => m.id !== id)
  const activeId = kept.activeId === id ? members[Math.max(0, at - 1)].id : kept.activeId
  const show = memberOf({ members, activeId }, activeId)
  return { family: members.length > 1 ? { members, activeId } : null, show }
}

/** A name given to an oligo (an empty name takes it away), written into the documents of the members that are not on screen: an oligo is its bases, whichever member it is in. */
export function withOligoNameGiven(state: FamilyState, sequence: string, name: string): FamilyState {
  const key = primerKey(sequence)
  const clean = cleanPrimerName(name)
  return {
    ...state,
    members: state.members.map((m) => {
      const names = { ...m.doc.oligoNames }
      delete names[key]
      if (clean) names[key] = clean
      return { ...m, doc: { ...m.doc, oligoNames: names } }
    }),
  }
}

/** The cloning method shared by all members of a family, or 'mixed' when at least two members use different methods (issue #255). */
export function familyMethodOf(members: readonly { doc: { method: Chemistry } }[]): Chemistry | 'mixed' {
  if (!members.length) return 'typeIIS'
  const first = members[0].doc.method
  return members.every((m) => m.doc.method === first) ? first : 'mixed'
}

/**
 * Sets the cloning method for every member of the family at once (issue #255). Steps set to 'one-pot' fall back to 'auto' when leaving Type IIS;
 * each member's stored plan is cleared and its queued job switches to the chosen chemistry so the family re-plans immediately.
 */
export function withMethodForAll(state: FamilyState, live: LiveConstruct, method: Chemistry): FamilyState {
  const kept = withLive(state, live)
  return {
    ...kept,
    members: kept.members.map((m) => {
      const steps = method !== 'typeIIS' && m.doc.steps === 'one-pot' ? 'auto' : m.doc.steps
      const job: CloningPlanJob | null = m.job
        ? {
            ...m.job,
            options: {
              ...m.job.options,
              chemistry: method,
              ...(m.job.options.typeIIS ? { typeIIS: { ...m.job.options.typeIIS, stages: steps } } : {}),
              ...(m.job.options.gibson ? { gibson: { ...m.job.options.gibson, stages: steps === 'one-pot' ? 'auto' : steps } } : {}),
            },
          }
        : null
      return { ...m, doc: { ...m.doc, method, steps, plan: null }, job }
    }),
  }
}

/** A member renamed; a name that no member has, an empty one changes nothing. */
export function withMemberRenamed(state: FamilyState, id: string, name: string): FamilyState {
  const clean = name.trim()
  if (!clean) return state
  const others = state.members.filter((m) => m.id !== id).map((m) => m.name)
  return { ...state, members: state.members.map((m) => (m.id === id ? { ...m, name: uniqueName(clean, others) } : m)) }
}

/** What the planners are asked for the members that are not on screen: the jobs of the others, in the order of the members (a member with nothing to ask is left out). */
export function otherJobsOf(state: FamilyState | null): CloningPlanJob[] {
  if (!state) return []
  return state.members.filter((m) => m.id !== state.activeId && m.job).map((m) => m.job as CloningPlanJob)
}

/** The ids of the members whose jobs `otherJobsOf` gives, in the same order. */
export function otherJobIdsOf(state: FamilyState | null): string[] {
  if (!state) return []
  return state.members.filter((m) => m.id !== state.activeId && m.job).map((m) => m.id)
}

/**
 * Builds or refreshes the planning job for a non-active family member against the currently active oligo tables (`activeOligos`),
 * so restoring a family (even with `plan: null`) or loading/enabling oligo tables after visiting a member never drops the member
 * or leaves its primers blind to existing lab oligos.
 */
export function memberJobForOligos(
  member: FamilyMember,
  activeOligos: readonly Oligo[] | undefined,
  fallback: { candidates: readonly string[]; ruleOverrides: RuleOverrides },
): CloningPlanJob | null {
  const { doc } = member
  if (doc.parts.length < 2) return null
  let options = member.job?.options
  if (!options) {
    const enzymes = enzymesOf(doc.enzymes, [...fallback.candidates])
    if (doc.method !== 'gibson' && !enzymes.length) return null
    const overhangs = pinsByIndex(doc.parts, choicesByPart(doc.overhangs, doc.parts))
    const overlapOn = overlapPinsByIndex(doc.parts, choicesByPart(doc.overlapSides ?? {}, doc.parts))
    const onePot = doc.method === 'typeIIS' && doc.steps === 'one-pot'
    options = withRuleOverrides(
      {
        chemistry: doc.method,
        typeIIS: { stages: doc.steps, enzymes, candidates: doc.enzymes === null, overhangs, junctionEnzymes: onePot ? pinsByIndex(doc.parts, choicesByPart(doc.junctionEnzymes, doc.parts)) : undefined },
        gibson: { stages: doc.steps === 'one-pot' ? 'auto' : doc.steps, ...(doc.method === 'gibson' && Object.keys(overlapOn).length ? { overlapOn } : {}) },
        hybrid: { enzymes, overhangs },
      },
      fallback.ruleOverrides,
    )
  }
  const parts = activeOligos && activeOligos.length > 0 ? planInputOf(doc.parts, activeOligos) : (member.job?.parts ?? planInputOf(doc.parts, []))
  return { parts, options }
}

// ---- what differs from the member before ----

const basesKeys = new WeakMap<object, string>()

/** What a part is as far as the family is concerned: its bases (a copy of a part has the same bases, a part swapped for another does not). Made once per part object (a part may be a stretch of a genome). */
const basesKey = (p: { sequence: string }): string => {
  let key = basesKeys.get(p)
  if (key === undefined) {
    key = `${p.sequence.length}:${hash53(p.sequence)}`
    basesKeys.set(p, key)
  }
  return key
}

/**
 * For every member, the ids of its parts that the member before it does not have (by their bases): what the ring of the member draws hatched. The first member has none; a part that is only moved is not
 * a change.
 */
export function changedPartIds(members: readonly { doc: { parts: readonly { id: string; sequence: string }[] } }[]): Set<string>[] {
  return members.map((m, i) => {
    if (i === 0) return new Set<string>()
    const before = new Set(members[i - 1].doc.parts.map(basesKey))
    return new Set(m.doc.parts.filter((p) => !before.has(basesKey(p))).map((p) => p.id))
  })
}

// ---- the family as a document ----

/** The plan of a member that is not on screen, written into its document in the form the file holds: the question it was asked (the planners' options and the existing oligos they took), with no answer. */
const NO_ANSWER: PlanFailure = { failed: true, reason: 'not planned', details: [] }

function documentOfMember(m: FamilyMember): CloningDocument {
  const job = m.job
  const answers: SavedPlan | null =
    job && job.parts.length === m.doc.parts.length && job.parts.every((p, i) => p.id === m.doc.parts[i].id) ? { outcome: NO_ANSWER, options: job.options, extras: job.parts.map(extrasOfPlannedPart) } : null
  return { ...m.doc, plan: answers }
}

/** The document the window is saved as: the construct on screen, and the family it belongs to (`serializeCloningDocument` writes it). */
export function documentOfFamily(state: FamilyState, live: LiveConstruct): CloningDocument {
  const kept = withLive(state, live)
  return { ...live.doc, family: { activeId: kept.activeId, members: kept.members.map((m) => ({ id: m.id, name: m.name, doc: m.id === kept.activeId ? live.doc : documentOfMember(m) })) } }
}

/** The family a document holds, or null where it holds none. The question each member was asked comes from the plan its document carries (`savedJobOf`). */
export function familyOfDocument(doc: CloningDocument | undefined): FamilyState | null {
  const family: CloningFamilyDocument | undefined = doc?.family
  if (!family) return null
  return { activeId: family.activeId, members: family.members.map((m) => ({ id: m.id, name: m.name, doc: m.doc, job: savedJobOf(m.doc) })) }
}

/**
 * What the unsaved-changes comparison reads of a window that is a FAMILY: the first member of the strip as the top level (the construct on screen where it is that one, else as it was put aside) and the whole
 * family as `family`. WHICH member is on screen is no change of what the file holds, so it is nowhere in it: choosing a member makes the window unsaved no more than a click on a map does.
 * `namesGiven` is the number of names given to oligos in this window, counted by the holder: the window of a member starts again at 0 when it is mounted anew, the window as a whole does not.
 */
export function familySnapshot(state: FamilyState, live: LiveConstruct, namesGiven: number): CloningSnapshot {
  const first = state.members[0]
  const doc = first.id === state.activeId ? live.doc : first.doc
  return cloningSnapshotOf({ parts: doc.parts, method: doc.method, steps: doc.steps, enzymes: doc.enzymes, overhangs: doc.overhangs, junctionEnzymes: doc.junctionEnzymes, overlapSides: doc.overlapSides, list: doc.list, oligoNamesGiven: namesGiven, listChosenHere: false, familyText: familySignature(state, live) })
}

/** What the unsaved-changes comparison reads of the family: who the members are and what each holds, as one text (the construct on screen is read from the window, not from here). */
export function familySignature(state: FamilyState | null, live: LiveConstruct | null): string {
  if (!state) return ''
  return JSON.stringify(
    state.members.map((m) => {
      const doc = m.id === state.activeId && live ? live.doc : m.doc
      const s = cloningSnapshotOf({ parts: doc.parts, method: doc.method, steps: doc.steps, enzymes: doc.enzymes, overhangs: doc.overhangs, junctionEnzymes: doc.junctionEnzymes, overlapSides: doc.overlapSides, list: doc.list, oligoNamesGiven: 0, listChosenHere: false })
      return [m.id, m.name, s.parts.map((p) => p.sig), s.method, s.steps, s.enzymes, s.overhangs, s.junctionEnzymes, s.overlapSides, s.list]
    }),
  )
}
