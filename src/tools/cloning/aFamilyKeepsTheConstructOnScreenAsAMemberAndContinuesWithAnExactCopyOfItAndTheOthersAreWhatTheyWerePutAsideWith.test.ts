// The family of a Custom cloning window (cloningFamily.ts): the button "Add family member" keeps the construct as it stands as a member and makes an exact copy that becomes the next member; another member is
// chosen after the one on screen has been put back into its own; one taken out leaves the rest; the family is written into the file of the window and comes back as it was (members, names, parts, the question each
// was asked), a window that is no family writes the file it always wrote. The parts are real parts with real bases; what a member "is" is read off them, not off the bookkeeping.
import { describe, expect, it } from 'vitest'
import { oligoNamesHeld, oligoNamesOfPlan, parseCloningDocument, serializeCloningDocument, type CloningDocument } from './cloningDocument'
import { planCloning } from './planCloning'
import type { PlanFailure } from './cloningTypes'
import { changedPartIds, documentOfFamily, familyOfDocument, familySignature, familySnapshot, nextMemberName, otherJobsOf, withMemberAdded, withMemberChosen, withMemberRemoved, withMemberRenamed, withOligoNameGiven, type FamilyState, type LiveConstruct } from './cloningFamily'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlanJob } from './cloningPlanJob'
import { randomDna } from './cloningTestSequences'

const part = (id: string, name: string, len: number, seed: number, template = false): AssemblyPart => ({
  id,
  name,
  sequence: randomDna(len, seed),
  source: name,
  ...(template ? { template: { sequence: randomDna(900, 77), circular: true, start: 0 } } : {}),
})
const docOf = (parts: AssemblyPart[]): CloningDocument => ({ parts, method: 'gibson', steps: 'auto', enzymes: null, overhangs: {}, junctionEnzymes: {}, overlapSides: {}, list: { name: '', annotateParts: true, productName: '' }, oligoNames: {}, plan: null })
const jobOf = (doc: CloningDocument): CloningPlanJob => ({ parts: doc.parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence })), options: { chemistry: 'gibson', gibson: { stages: 'single' } } })
const live = (parts: AssemblyPart[]): LiveConstruct => {
  const doc = docOf(parts)
  return { doc, job: jobOf(doc) }
}
const BB = part('p1', 'Backbone', 700, 1)
const M1 = part('p2', 'Module 1', 500, 2)
const M2a = part('p3', 'Module 2a', 600, 3)
const M2b = part('p9', 'Module 2b', 640, 4)
const M3 = part('p4', 'Module 3', 520, 5)
const idsOf = (s: FamilyState) => s.members.map((m) => m.id)
const namesOf = (s: FamilyState) => s.members.map((m) => m.name)

describe('the button "Add family member"', () => {
  it('keeps the construct on screen as the first member and makes an exact copy of it the second, which is the one shown', () => {
    const first = live([BB, M1, M2a, M3])
    const family = withMemberAdded(null, first)
    expect(namesOf(family)).toEqual(['Construct 1', 'Construct 2'])
    expect(family.activeId).toBe(family.members[1].id)
    // the two are the same construct: the same parts with the same bases, in the same order
    for (const m of family.members) expect(m.doc.parts.map((p) => [p.id, p.sequence])).toEqual(first.doc.parts.map((p) => [p.id, p.sequence]))
    expect(family.members.every((m) => m.job === first.job)).toBe(true)
  })

  it('stores the construct on screen in the member that is shown, then copies it: what was changed in the copy is in the second member, and the first stays as it was kept', () => {
    const family = withMemberAdded(null, live([BB, M1, M2a, M3]))
    // the user swaps module 2 in the copy and presses the button again
    const swapped = live([BB, M1, M2b, M3])
    const three = withMemberAdded(family, swapped)
    expect(namesOf(three)).toEqual(['Construct 1', 'Construct 2', 'Construct 3'])
    expect(three.activeId).toBe(three.members[2].id)
    expect(three.members[0].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
    expect(three.members[1].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2b', 'Module 3'])
    expect(three.members[2].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2b', 'Module 3'])
  })
})

describe('choosing, taking out and renaming a member', () => {
  const family = withMemberAdded(withMemberAdded(null, live([BB, M1, M2a, M3])), live([BB, M1, M2b, M3]))

  it('puts the construct on screen back into its own member before another one is shown', () => {
    // member 3 is on screen and has been changed to one part less; choosing member 1 keeps that change in member 3
    const edited = live([BB, M1, M3])
    const chosen = withMemberChosen(family, edited, family.members[0].id)
    expect(chosen.activeId).toBe(family.members[0].id)
    expect(chosen.members[2].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3'])
    expect(chosen.members[0].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
  })

  it('takes a member out and shows the one before it where it was the one on screen; with one construct left the window is no family any more', () => {
    const { family: two, show } = withMemberRemoved(family, live([BB, M1, M2b, M3]), family.members[2].id)
    expect(two && idsOf(two)).toEqual([family.members[0].id, family.members[1].id])
    expect(show.id).toBe(family.members[1].id)
    const left = withMemberRemoved(two!, live([BB, M1, M2b, M3]), two!.members[0].id)
    expect(left.family).toBeNull()
    expect(left.show.id).toBe(two!.members[1].id)
    // a member that is not on screen is taken out and the one on screen stays
    const other = withMemberRemoved(family, live([BB, M1, M2b, M3]), family.members[0].id)
    expect(other.show.id).toBe(family.activeId)
  })

  it('renames a member under a name that no other member has, and ignores an empty name; the next default name is the least free one', () => {
    expect(namesOf(withMemberRenamed(family, family.members[0].id, 'Construct 2'))).toEqual(['Construct 2 (2)', 'Construct 2', 'Construct 3'])
    expect(withMemberRenamed(family, family.members[0].id, '   ')).toBe(family)
    // two members, one of them named "Construct 3": the next free one is "Construct 4"
    expect(nextMemberName([{ name: 'Construct 1' }, { name: 'Construct 3' }])).toBe('Construct 4')
    expect(nextMemberName([{ name: 'Construct 1' }, { name: 'Construct 2' }])).toBe('Construct 3')
  })
})

describe('what the others are asked, and what differs from the member before', () => {
  const family = withMemberAdded(withMemberAdded(null, live([BB, M1, M2a, M3])), live([BB, M1, M2b, M3]))

  it('asks for the jobs of the members that are not on screen, and leaves out a member that has nothing to plan', () => {
    expect(otherJobsOf(family)).toHaveLength(2)
    expect(otherJobsOf(null)).toEqual([])
    const noJob: FamilyState = { ...family, members: family.members.map((m, i) => (i === 0 ? { ...m, job: null } : m)) }
    expect(otherJobsOf(noJob)).toHaveLength(1)
  })

  it('names as changed the parts the member before it does not have, by their bases: a part swapped is changed, a part only moved is not, the first member has none', () => {
    const second = [BB, M1, M2b, M3]
    const moved = [M1, BB, M2b, M3]
    const sets = changedPartIds([{ doc: { parts: [BB, M1, M2a, M3] } }, { doc: { parts: second } }, { doc: { parts: moved } }])
    expect([...sets[0]]).toEqual([])
    expect([...sets[1]]).toEqual(['p9'])
    expect([...sets[2]]).toEqual([])
  })

  it('writes a name given to an oligo into the document of every member, and takes it away again', () => {
    const named = withOligoNameGiven(family, 'acgtacgtacgtacgtacgtacgt', 'oDC201')
    for (const m of named.members) expect(m.doc.oligoNames).toEqual({ ACGTACGTACGTACGTACGTACGT: 'oDC201' })
    const cleared = withOligoNameGiven(named, 'ACGTACGTACGTACGTACGTACGT', '')
    for (const m of cleared.members) expect(m.doc.oligoNames).toEqual({})
  })

  it('reads as changed, for the unsaved-changes comparison, whatever changes in a member or in the names', () => {
    const before = familySignature(family, null)
    expect(familySignature(family, null)).toBe(before)
    expect(familySignature(withMemberRenamed(family, family.members[0].id, 'Series A'), null)).not.toBe(before)
    expect(familySignature(withMemberAdded(family, live([BB, M1, M2b, M3])), null)).not.toBe(before)
    expect(familySignature(null, null)).toBe('')
  })

  it('reads the family for the unsaved-changes comparison the same whichever member is on screen: choosing a member changes nothing of what the file holds', () => {
    // member 3 on screen, then member 1: each read the way the window gives itself (the construct on screen from its window, the others as they were put aside)
    const threeOnScreen = withMemberAdded(withMemberAdded(null, live([BB, M1, M2a, M3])), live([BB, M1, M2b, M3]))
    const onScreen3 = live([BB, M1, M2b, M3])
    const read3 = JSON.stringify(familySnapshot(threeOnScreen, onScreen3, 0))
    const chosen1 = withMemberChosen(threeOnScreen, onScreen3, threeOnScreen.members[0].id)
    const read1 = JSON.stringify(familySnapshot(chosen1, live([BB, M1, M2a, M3]), 0))
    expect(read1).toBe(read3)
    // ... and the second member on screen as well
    const chosen2 = withMemberChosen(chosen1, live([BB, M1, M2a, M3]), threeOnScreen.members[1].id)
    expect(JSON.stringify(familySnapshot(chosen2, live([BB, M1, M2b, M3]), 0))).toBe(read3)
  })

  it('reads as changed what a member holds, wherever it is, and the names given to oligos', () => {
    const state = withMemberAdded(withMemberAdded(null, live([BB, M1, M2a, M3])), live([BB, M1, M2b, M3]))
    const base = JSON.stringify(familySnapshot(state, live([BB, M1, M2b, M3]), 0))
    // the member on screen loses a part
    expect(JSON.stringify(familySnapshot(state, live([BB, M1, M2b]), 0))).not.toBe(base)
    // a member that is not on screen holds one part less: put aside that way
    const put = withMemberChosen(state, live([BB, M1, M2b, M3]), state.members[0].id)
    const less = { ...put, members: put.members.map((m, i) => (i === 1 ? { ...m, doc: { ...m.doc, parts: m.doc.parts.slice(0, 3) } } : m)) }
    expect(JSON.stringify(familySnapshot(less, live([BB, M1, M2a, M3]), 0))).not.toBe(JSON.stringify(familySnapshot(put, live([BB, M1, M2a, M3]), 0)))
    // a name given to an oligo
    expect(JSON.stringify(familySnapshot(state, live([BB, M1, M2b, M3]), 1))).not.toBe(base)
  })
})

describe('the names a document holds of its oligos', () => {
  // a real plan of real parts: the names are those of ITS oligos, by their bases
  const plan = planCloning(
    [BB, M1, M2a, M3].map((p) => ({ id: p.id, name: p.name, sequence: p.sequence })),
    { chemistry: 'gibson', gibson: { stages: 'single' } },
  )
  if ('failed' in plan) throw new Error('the plan of the parts failed: ' + plan.reason)
  const oligo = plan.primers.find((p) => !p.existing)!
  const own = { [oligo.sequence.toUpperCase()]: 'oOWN001', ACGTACGTACGTACGTACGTACGT: 'oOTHER' }
  const none = new Map<string, string>()

  it('are the names of the oligos of the plan where the plan is there, whatever else the window knows', () => {
    const held = oligoNamesHeld(plan, own, none, own)
    expect(held).toEqual(oligoNamesOfPlan(plan, own, none))
    expect(held[oligo.sequence.toUpperCase()]).toBe('oOWN001')
    // a name for bases that no oligo of the plan has is not held
    expect(held.ACGTACGTACGTACGTACGTACGT).toBeUndefined()
  })

  it('are the names the window holds itself where its plan is not there yet, so that a member of a family left early keeps what it had', () => {
    expect(oligoNamesHeld(null, own, none, own)).toEqual(own)
    const failed: PlanFailure = { failed: true, reason: 'no plan', details: [] }
    expect(oligoNamesHeld(failed, own, none, own)).toEqual(own)
  })

  it('are nothing where the plan is not there and the window is no family: what it always was', () => {
    expect(oligoNamesHeld(null, own, none, null)).toEqual({})
    expect(oligoNamesHeld({ failed: true, reason: 'no plan', details: [] }, own, none, null)).toEqual({})
  })
})

describe('the family in the file of the window', () => {
  const T1 = part('p5', 'Cassette', 400, 6, true)
  const T2 = part('p6', 'Cassette 2', 420, 8, true)
  const family = withMemberAdded(withMemberAdded(null, live([BB, T1, M2a])), live([BB, T2, M2a]))

  it('comes back as it was: the members with their names, parts and bases, the one that was on screen, and the question each member was asked', () => {
    const doc = documentOfFamily(family, live([BB, T2, M2a]))
    const read = parseCloningDocument(serializeCloningDocument(doc))
    const back = familyOfDocument(read)!
    expect(namesOf(back)).toEqual(namesOf(family))
    expect(back.activeId).toBe(family.activeId)
    back.members.forEach((m, i) => expect(m.doc.parts.map((p) => [p.id, p.name, p.sequence])).toEqual(family.members[i].doc.parts.map((p) => [p.id, p.name, p.sequence])))
    // the question of a member that was put aside is in the file (the planners' options and parts), so that the family is planned the same on another PC
    back.members.filter((m) => m.id !== back.activeId).forEach((m, k) => {
      const kept = family.members.filter((x) => x.id !== family.activeId)[k]
      expect(m.job?.options).toEqual(kept.job?.options)
      expect(m.job?.parts.map((p) => [p.id, p.sequence])).toEqual(kept.job?.parts.map((p) => [p.id, p.sequence]))
    })
  })

  it('holds a source construct that two members were cut from once, and holds the construct of the window at the top of the file', () => {
    const doc = documentOfFamily(family, live([BB, T2, M2a]))
    const raw = JSON.parse(serializeCloningDocument(doc))
    // both cassettes are cut from one construct: it is written ONCE, however many members and parts hold it
    expect(Object.keys(raw.sources)).toHaveLength(1)
    expect(raw.parts.map((p: { id: string }) => p.id)).toEqual(['p1', 'p6', 'p3'])
    expect(raw.family.members.find((m: { id: string; parts?: unknown }) => m.id === family.activeId).parts).toBeUndefined()
  })

  it('is a file that an older reading still opens as one construct, and a window that is no family writes the keys it always wrote, in the order it always wrote them', () => {
    const alone = JSON.parse(serializeCloningDocument(docOf([BB, M1, M2a])))
    expect(Object.keys(alone)).toEqual(['format', 'version', 'savedAt', 'parts', 'sources', 'list', 'method', 'steps', 'enzymes', 'overhangs', 'junctionEnzymes', 'oligoNames', 'plan'])
    expect(parseCloningDocument(serializeCloningDocument(docOf([BB, M1, M2a]))).family).toBeUndefined()
    expect(familyOfDocument(parseCloningDocument(serializeCloningDocument(docOf([BB, M1, M2a]))))).toBeNull()
  })

  it('refuses a family that is not one: two members under one id, one member, an active member that is not among them', () => {
    const text = serializeCloningDocument(documentOfFamily(family, live([BB, T2, M2a])))
    const broken = (change: (f: { activeId: string; members: { id: string; name: string }[] }) => void) => {
      const raw = JSON.parse(text)
      change(raw.family)
      return JSON.stringify(raw)
    }
    expect(() => parseCloningDocument(broken((f) => (f.members[0].id = f.members[1].id)))).toThrow(/two family members have the same id/)
    expect(() => parseCloningDocument(broken((f) => (f.members = f.members.filter((m) => m.id === f.activeId))))).toThrow(/incomplete \(family\)/)
    expect(() => parseCloningDocument(broken((f) => (f.activeId = 'nobody')))).toThrow(/the member on screen is not among the members/)
  })
})
