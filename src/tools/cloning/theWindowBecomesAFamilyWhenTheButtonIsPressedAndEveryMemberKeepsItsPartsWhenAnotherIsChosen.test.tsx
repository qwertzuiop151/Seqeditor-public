// The whole Custom cloning window as a family (CloningView.tsx), mounted on the DOM stand-in (workspace/headlessDomForComponentTests.ts) with the planners' worker replaced by one that plans at once with the real
// functions: the button "Add family member" keeps the construct as a member and continues with a copy of it; the tabs of the family appear (a tab for every member and the tab Family); the plan is asked for as a
// FAMILY (one question for every member, the construct on screen first); another member chosen puts ITS parts back into the list of the window exactly as they were kept; the tab Family shows the page of the
// family (the list of all oligos, the buttons for the numbers) in place of the page of the construct, which comes back as it was left; the window is saved as one file with all the members and one registration for
// its whole life; a member taken out and the family is a plain window again. The parts of the list are read from the window's own list, the document from what the Workspace would write.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from '../../enzymes/localStorageMock'
import { click, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { toolDocumentOf } from '../../workspace/toolDocuments'
import { assemblyListOfWindow, resetAssemblyPartsCache } from './assemblyList'
import { parseCloningDocument } from './cloningDocument'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { runCloningFamilyJob, type CloningFamilyJob } from './cloningFamilyJob'
import CloningView from './CloningView'

// `hold`: the answers of the family's planners are kept back (in `held`) until the test lets them go, so that a member can be left before the plan of the family has landed for it
const seen = vi.hoisted(() => ({ familyJobs: [] as unknown[], planProps: [] as { inFamily?: boolean; familyDone?: boolean }[], hold: false, held: [] as (() => void)[] }))
vi.mock('../../io/useOligoTables', () => {
  const tables = { tables: [], merged: { oligos: [] } }
  return { useOligoTables: () => tables }
})
// the plan result needs the application around it: a stand-in that marks where it stands and keeps what it was given
vi.mock('./PlanResult', async () => {
  const { createElement } = await import('react')
  return { default: (p: { inFamily?: boolean }) => (seen.planProps.push(p as never), createElement('div', { 'data-plan-result': '' })) }
})
// the pills of the oligo lists and their notice need the application around them as well: the page of the family is drawn with the lists left out (the chain of the buttons is the real hook)
vi.mock('./OligoListChooser', async (importOriginal) => ({ ...(await importOriginal<typeof import('./OligoListChooser')>()), default: () => null }))
vi.mock('../../workspace/OligoListsStart', () => ({ OligoListsNotice: () => null }))
vi.mock('../../ui/WipBadge', () => ({ default: () => null }))
vi.mock('../../enzymes/EnzymeCombobox', () => ({ default: () => null }))
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({ default: () => null }))
// the client of the worker: a family is planned at once with the real function, a single plan is asked for and never answered (the window draws what it has)
vi.mock('./cloningPlanClient', async () => {
  const { runCloningFamilyJob } = await import('./cloningFamilyJob')
  return {
    requestCloningPlan: () => () => undefined,
    requestFamilyPlan: (job: CloningFamilyJob, done: (o: unknown) => void) => {
      seen.familyJobs.push(job)
      const answer = () => done(runCloningFamilyJob(job))
      if (seen.hold) {
        seen.held.push(answer)
        return () => void (seen.held = seen.held.filter((f) => f !== answer))
      }
      const t = setTimeout(answer, 0)
      return () => clearTimeout(t)
    },
  }
})

const dom = shim as { Element: { prototype: object } }
// the window has a <select> (Steps), whose options react-dom counts at mount: the stand-in element has none
Object.defineProperty(dom.Element.prototype, 'options', { get: () => [] })
// the name of a member just made is selected for typing over: the stand-in has no selection to make
for (const name of ['select', 'focus']) if (!(name in dom.Element.prototype)) Object.defineProperty(dom.Element.prototype, name, { value: () => undefined, configurable: true, writable: true })
const api = { openFile: () => undefined, openToolResult: () => undefined, openExistingFile: () => undefined } as unknown as Parameters<typeof CloningView>[0]['api']

const named = (name: string, len: number, seed: number) => ({ name, sequence: randomDna(len, seed, ALL_SITES), source: name })
const BB = named('Backbone', 2000, 31)
const M1 = named('Module 1', 700, 32)
const M2a = named('Module 2a', 600, 33)
const M2b = named('Module 2b', 640, 34)
const M3 = named('Module 3', 650, 35)

let mounted: { unmount: () => Promise<void> } | null = null
beforeEach(() => {
  installLocalStorageMock()
  resetAssemblyPartsCache()
  seen.familyJobs.length = 0
  seen.planProps.length = 0
  seen.hold = false
  seen.held = []
})
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
})

const buttons = () => everyNode().filter((n) => n.tagName === 'BUTTON')
const byText = (text: string): ShimNode | undefined => buttons().find((b) => b.textContent.trim() === text)
const strip = () => everyNode().find((n) => n.attributes?.['data-family-strip'] !== undefined)
// the tabs of the constructs, in the order of the strip, and the tab of the family
const radios = () => (strip() ? everyNode(strip()).filter((n) => n.attributes?.role === 'tab' && n.attributes?.['data-family-member'] !== undefined) : [])
const familyTab = () => (strip() ? everyNode(strip()).find((n) => n.attributes?.['data-family-tab'] !== undefined) : undefined)
const familyPage = () => everyNode().find((n) => n.attributes?.['data-family-page'] !== undefined)
const planResult = () => everyNode().find((n) => n.attributes?.['data-plan-result'] !== undefined)
// the word on the tab Family: drawn in the blue of the main action while the next step of the oligo chain is on the page of the family and a page of a construct is on screen
const familyWordBackground = (): string | undefined => {
  const word = everyNode(familyTab()).find((n) => n.tagName === 'SPAN' && n.textContent.trim() === 'Family')
  return (word as unknown as { style?: Record<string, string> } | undefined)?.style?.background || undefined // react-dom sets a removed style to ''
}
const later = () => settled(() => new Promise<void>((r) => setTimeout(r, 20)))

describe('the Custom cloning window as a family', () => {
  it('starts as a plain window, becomes a family when the button is pressed, keeps each member as it was put aside, and is a plain window again when one construct is left', async () => {
    const payload = {}
    const list = assemblyListOfWindow(payload)
    for (const p of [BB, M1, M2a, M3]) list.add(p)
    mounted = await mount(<CloningView api={api} payload={payload} />)
    await click(byText('Gibson')!)

    // before the first press: no strip, the button beside Clear, the plan of the one construct (no family job)
    expect(strip()).toBeUndefined()
    expect(byText('Add family member')).toBeDefined()
    expect(seen.familyJobs).toHaveLength(0)

    // the first press: two members, the copy on screen, the strip and no second button beside Clear
    await click(byText('Add family member')!)
    await later()
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'true'])
    expect(buttons().filter((b) => b.textContent.trim() === 'Add family member')).toHaveLength(1)
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
    // the plan is asked for as a family: the question of the construct on screen first, then the one put aside
    const job = seen.familyJobs[seen.familyJobs.length - 1] as CloningFamilyJob
    expect(job.members).toHaveLength(2)
    expect(job.members[0].parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])

    // the copy is changed: module 2 swapped; the first member stays as it was kept
    const m2a = list.getParts().find((p) => p.name === 'Module 2a')!
    await settled(() => {
      list.remove(m2a.id)
      list.add(M2b)
    })
    await later()
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    const swapped = seen.familyJobs[seen.familyJobs.length - 1] as CloningFamilyJob
    expect(swapped.members[0].parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(swapped.members[1].parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])

    // another member chosen: ITS parts are in the list again, exactly as they were kept; and back: the swapped ones
    const doc = toolDocumentOf(payload)!
    const comparedBefore = JSON.stringify(doc.snapshot())
    await click(radios()[0])
    await later()
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['true', 'false'])
    // which member is on screen is no change of what the file holds: what the unsaved-changes comparison reads is the same, so the window is not unsaved for it
    expect(JSON.stringify(doc.snapshot())).toBe(comparedBefore)
    await click(radios()[1])
    await later()
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(JSON.stringify(doc.snapshot())).toBe(comparedBefore)

    // the window is ONE document for all of it: the file holds both members and the one on screen is at the top
    const file = parseCloningDocument(doc.serialize())
    expect(file.family?.members.map((m) => m.name)).toEqual(['Construct 1', 'Construct 2'])
    expect(file.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(file.family?.members[0].doc.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
    expect((doc.snapshot() as { family?: string }).family).toBeTruthy()

    // the page of the construct in a family has no list of the family's oligos and no buttons for the numbers: they stand on the page of the family
    expect(planResult()).toBeDefined()
    expect(familyPage()).toBeUndefined()
    expect(everyNode().some((n) => n.attributes?.['data-family-oligos'] !== undefined)).toBe(false)
    expect(seen.planProps[seen.planProps.length - 1].inFamily).toBe(true)

    // one member taken out (the confirmation is answered yes where nothing asks): one construct is left and the window is a plain window
    await click(buttons().find((b) => b.attributes?.['aria-label'] === 'Remove Construct 1 from the family')!)
    await later()
    expect(strip()).toBeUndefined()
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(parseCloningDocument(doc.serialize()).family).toBeUndefined()
  })

  it('a window that holds parts can be saved, a family as well, and a window that holds none says why it cannot (Save is greyed out with that reason)', async () => {
    // the registered document answers null where nothing is in the way, and a reason where there is nothing to save: a null must not be taken for "no answer"
    const payload = {}
    const list = assemblyListOfWindow(payload)
    for (const p of [BB, M1, M2a, M3]) list.add(p)
    mounted = await mount(<CloningView api={api} payload={payload} />)
    await later()
    const doc = toolDocumentOf(payload)!
    expect(doc.emptyReason()).toBeNull()
    await click(byText('Gibson')!)
    await click(byText('Add family member')!)
    await later()
    expect(radios()).toHaveLength(2)
    expect(doc.emptyReason()).toBeNull()
    await click(radios()[0])
    await later()
    expect(doc.emptyReason()).toBeNull()
    await mounted.unmount()

    // a window opened empty starts from the app's list of parts, which holds nothing: the first window's parts are not carried over
    installLocalStorageMock()
    resetAssemblyPartsCache()
    const empty = {}
    mounted = await mount(<CloningView api={api} payload={empty} />)
    await later()
    expect(toolDocumentOf(empty)!.emptyReason()).toBe('The assembly contains no parts.')
  })

  it('shows the page of the family when the tab Family is pressed, in place of the page of the construct, which comes back as it was left; the construct on screen goes on while the page of the family is shown', async () => {
    const payload = {}
    const list = assemblyListOfWindow(payload)
    for (const p of [BB, M1, M2a, M3]) list.add(p)
    mounted = await mount(<CloningView api={api} payload={payload} />)
    await click(byText('Gibson')!)
    await click(byText('Add family member')!)
    await later()
    const m2a = list.getParts().find((p) => p.name === 'Module 2a')!
    await settled(() => {
      list.remove(m2a.id)
      list.add(M2b)
    })
    await later()
    // the page of the construct is on screen
    expect(planResult()).toBeDefined()
    expect(familyPage()).toBeUndefined()
    expect(familyTab()!.attributes?.['aria-selected']).toBe('false')
    // no oligo table is known to the window (the stand-in of the tables holds none) and the family has new oligos: the next step is the table, on the page of the family, and the tab says so in the blue
    expect(familyWordBackground()).toBe('#2d72d2')
    const jobsBefore = seen.familyJobs.length

    // the tab Family: the page of the family in place of the page of the construct, and no construct is selected
    await click(familyTab()!)
    await later()
    expect(familyPage()).toBeDefined()
    expect(planResult()).toBeUndefined()
    expect(familyTab()!.attributes?.['aria-selected']).toBe('true')
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'false'])
    // the page is on screen: its own buttons carry the blue, the word of the tab does not
    expect(familyWordBackground()).toBeUndefined()
    // the line that says what the family needs, and the three buttons that act on the new oligos of every member
    const page = familyPage()!
    expect(everyNode(page).map((n) => n.textContent).join(' ')).toMatch(/\d+ constructs, \d+ oligos/)
    for (const text of ['Number oligos', 'Copy', 'Add to oligo tables']) expect(buttons().some((b) => b.textContent.trim() === text)).toBe(true)
    // every oligo of the family once: as many rows as the family has distinct oligos, whichever members use them
    const outcome = runCloningFamilyJob(seen.familyJobs[seen.familyJobs.length - 1] as CloningFamilyJob)
    const sequences = everyNode(page).filter((n) => n.tagName === 'TD' && /^[ACGT]{15,}$/.test(n.textContent.trim()))
    expect(sequences).toHaveLength(outcome.oligos.length)
    // "Copy" takes the new oligos of the WHOLE family, one per line: the oligos of the construct on screen and those of the one put aside
    const written: string[] = []
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (t: string) => void written.push(t) } }, configurable: true })
    await click(buttons().find((b) => b.textContent.trim() === 'Copy')!)
    await later()
    expect(written).toHaveLength(1)
    expect(written[0].split(String.fromCharCode(10))).toHaveLength(outcome.oligos.filter((o) => !o.existing).length)

    // the window is the same document while the page of the family is on screen: the construct that was on screen is still the one at the top of the file, with its parts as they were
    const file = parseCloningDocument(toolDocumentOf(payload)!.serialize())
    expect(file.family?.members.map((m) => m.name)).toEqual(['Construct 1', 'Construct 2'])
    expect(file.parts.map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])

    // the tab of the construct that was on screen: its page is back, as it was left, and nothing was asked of the planners again
    await click(radios()[1])
    await later()
    expect(familyPage()).toBeUndefined()
    expect(planResult()).toBeDefined()
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'true'])
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 3', 'Module 2b'])
    expect(seen.familyJobs).toHaveLength(jobsBefore)

    // from the page of the family another construct is chosen: its page, with its parts, and the tab Family is no longer selected
    await click(familyTab()!)
    await later()
    await click(radios()[0])
    await later()
    expect(familyPage()).toBeUndefined()
    expect(familyTab()!.attributes?.['aria-selected']).toBe('false')
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['true', 'false'])
    expect(list.getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])

    // the button that adds a member, pressed on the page of the family, leads to the page of the new construct
    await click(familyTab()!)
    await later()
    await click(byText('Add family member')!)
    await later()
    expect(familyPage()).toBeUndefined()
    expect(radios()).toHaveLength(3)
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'false', 'true'])

    // a construct taken out on the page of the family: with one left the window is a plain window again, on the page of that construct
    await click(familyTab()!)
    await later()
    await click(buttons().find((b) => b.attributes?.['aria-label'] === 'Remove Construct 3 from the family')!)
    await later()
    await click(buttons().find((b) => b.attributes?.['aria-label'] === 'Remove Construct 2 from the family')!)
    await later()
    expect(strip()).toBeUndefined()
    expect(familyPage()).toBeUndefined()
    // the page of the construct (its header with the choice of the method, and the button that starts a family beside Clear), not a page of the family
    expect(byText('Gibson')).toBeDefined()
    expect(buttons().filter((b) => b.textContent.trim() === 'Add family member')).toHaveLength(1)
  })

  it('keeps the name given to an oligo in a member that is left before the plan of the family has landed for it', async () => {
    const payload = {}
    const list = assemblyListOfWindow(payload)
    for (const p of [BB, M1, M2a, M3]) list.add(p)
    mounted = await mount(<CloningView api={api} payload={payload} />)
    await click(byText('Gibson')!)
    await click(byText('Add family member')!)
    await later()
    // an oligo of the family, named in the construct on screen: the name goes to every member under the bases of the oligo
    const sequence = runCloningFamilyJob(seen.familyJobs[seen.familyJobs.length - 1] as CloningFamilyJob).oligos[0].sequence.toUpperCase()
    ;(seen.planProps[seen.planProps.length - 1] as unknown as { onRenamePrimer: (s: string, n: string) => void }).onRenamePrimer(sequence, 'oKEEP001')
    await later()
    // the first member chosen and left again AT ONCE: the plan of the family is not there yet for it (the list of the family's oligos comes with it), and what the window holds of the names must not be lost
    const familyOligosShown = () => everyNode().some((n) => n.attributes?.['data-family-oligos'] !== undefined)
    seen.hold = true
    await click(radios()[0])
    expect(familyOligosShown()).toBe(false)
    await click(radios()[1])
    seen.hold = false
    await settled(() => seen.held.splice(0).forEach((answer) => answer()))
    await later()
    const file = parseCloningDocument(toolDocumentOf(payload)!.serialize())
    expect(file.family?.members.map((m) => m.doc.oligoNames[sequence])).toEqual(['oKEEP001', 'oKEEP001'])
    expect(file.oligoNames[sequence]).toBe('oKEEP001')
  })

  it('holds the plan of a member on screen as long as nothing else is asked: a file with a family opens as the family, with the member that was on screen', async () => {
    const payload0 = {}
    const list0 = assemblyListOfWindow(payload0)
    for (const p of [BB, M1, M2a, M3]) list0.add(p)
    const first = await mount(<CloningView api={api} payload={payload0} />)
    await click(byText('Gibson')!)
    await click(byText('Add family member')!)
    await later()
    const text = toolDocumentOf(payload0)!.serialize()
    await first.unmount()

    // opened again from its file: a payload with the document, as the Workspace makes it
    resetAssemblyPartsCache()
    const payload = { document: parseCloningDocument(text) }
    mounted = await mount(<CloningView api={api} payload={payload} />)
    await later()
    expect(radios().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'true'])
    expect(assemblyListOfWindow(payload).getParts().map((p) => p.name)).toEqual(['Backbone', 'Module 1', 'Module 2a', 'Module 3'])
  })
})
