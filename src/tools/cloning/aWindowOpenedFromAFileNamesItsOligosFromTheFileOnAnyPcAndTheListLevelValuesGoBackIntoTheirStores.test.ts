// A saved Custom cloning window (cloningDocument.ts) on ANOTHER PC. Two things that a file carries and that this PC may disagree with:
//
// 1. THE NAMES OF THE OLIGOS. The file holds the names the window SHOWED (`oligoNamesOfPlan`: the chosen list's names, the remembered ones, the ones given), and a window opened from it is frozen to them
//    (`namesOfWindow`): the oligo list this PC has chosen and the names this PC remembers rename nothing in it, so that "Open product" and "Open assembly map" write the very texts of the original on any PC with any
//    oligo lists; once the user chooses a list tile in that window the chosen list names the oligos it holds (primerNames.ts).
// 2. THE LIST-LEVEL VALUES: the name of the list and the setting "Annotate parts" go back into their stores with the parts (`restoreAssemblyParts`), so that parts added afterwards follow the setting.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { addAssemblyPart, getAnnotateParts, getAssemblyName, getAssemblyParts, resetAssemblyPartsCache, restoreAssemblyParts } from './assemblyParts'
import { NO_LIST_NAMES, namesOfWindow, oligoNamesOfPlan, parseCloningDocument, restoredPlanOf, serializeCloningDocument } from './cloningDocument'
import { cloningTestStates, downstreamOf, otherPcOf } from './cloningDocumentTestStates'
import { isFailure } from './cloningTypes'
import { primerBases, primerKey } from './primerNames'

const states = cloningTestStates()
const planOf = (s: (typeof states)[number]) => {
  const plan = s.outcome
  if (isFailure(plan)) throw new Error('the states hold plans')
  return plan
}
const PARTS = ['name', 'product', 'map', 'oligos', 'pcrs', 'steps', 'junctions', 'warnings', 'verdict'] as const
const differing = (a: ReturnType<typeof downstreamOf>, b: ReturnType<typeof downstreamOf>) => PARTS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))

describe('the names a file keeps of the oligos are the names the window showed', () => {
  const state = states.find((s) => s.name === 'chosen-overhang-and-names')!
  const plan = planOf(state)
  const fresh = plan.primers.filter((p) => !p.existing)

  it('holds the names of the chosen list for the oligos it holds, the given or remembered names for the others, and nothing for an oligo that still has the planners\' number or one of the lab\'s tables', () => {
    expect(fresh.length).toBeGreaterThanOrEqual(3)
    const list = new Map([[primerBases(fresh[0].sequence), 'oFromList1']])
    const given = { [primerKey(fresh[0].sequence)]: 'oGiven1', [primerKey(fresh[1].sequence)]: 'oGiven2' }
    const kept = oligoNamesOfPlan(plan, given, list)
    expect(kept[primerKey(fresh[0].sequence)]).toBe('oFromList1') // the chosen list defines the name of an oligo it holds, over the one given
    expect(kept[primerKey(fresh[1].sequence)]).toBe('oGiven2')
    for (const p of fresh.slice(2)) expect(kept[primerKey(p.sequence)], 'an oligo with no name of its own stays with the planners\' number').toBeUndefined()
    expect(oligoNamesOfPlan(plan, {}, NO_LIST_NAMES)).toEqual({})
    expect(oligoNamesOfPlan(null, given, list)).toEqual({})
  })

  it('does not hold an oligo of the lab\'s tables: it keeps its name in the plan itself', () => {
    const withTable = states.find((s) => s.name === 'typeIIS-two-step-existing-oligos')!
    const p = planOf(withTable)
    const existing = p.primers.filter((x) => x.existing)
    expect(existing.length).toBeGreaterThan(0)
    const asked = Object.fromEntries(existing.map((x) => [primerKey(x.sequence), 'ignored']))
    expect(Object.keys(oligoNamesOfPlan(p, asked, new Map(existing.map((x) => [primerBases(x.sequence), 'ignored'])))).filter((k) => existing.some((x) => primerKey(x.sequence) === k))).toEqual([])
  })
})

describe.each(states.map((s) => [s.name, s] as const))('the saved window %s opened on another PC', (_name, state) => {
  const plan = planOf(state)
  const document = state.document
  const jobParts = state.job.parts
  // the PC the window was made on has chosen a list that holds the first new oligo under a name of its own: the window SHOWS that name, and the file keeps it
  const fresh = plan.primers.filter((p) => !p.existing)
  const originalList = new Map(fresh.slice(0, 1).map((p) => [primerBases(p.sequence), 'oOriginalList1'] as const))
  const original = downstreamOf(plan, document.parts, jobParts, document.list, document.oligoNames, originalList)
  const file = { ...document, oligoNames: oligoNamesOfPlan(plan, document.oligoNames, originalList) }
  const back = parseCloningDocument(serializeCloningDocument(file))
  const restored = restoredPlanOf(back)!
  const other = otherPcOf(plan)
  const otherList = new Map(other.chosenListNames)
  const atOther = (input: { fromFile: boolean; listChosenHere: boolean }) => {
    const { names, listNames } = namesOfWindow({ ...input, ownNames: back.oligoNames, rememberedNames: other.rememberedNames, chosenListNames: otherList })
    if (isFailure(restored.plan)) throw new Error('the plan is stored')
    return downstreamOf(restored.plan, back.parts, restored.job.parts, back.list, names, listNames)
  }

  it('shows the name the original showed for the oligo of its chosen list', () => {
    expect(back.oligoNames[primerKey(fresh[0].sequence)]).toBe('oOriginalList1')
    expect(original.oligos.some((o) => o.name === 'oOriginalList1')).toBe(true)
  })

  it('writes the very product and assembly map of the original, whichever oligo list and remembered names this PC has (opened from a file, no list chosen in it)', () => {
    const there = atOther({ fromFile: true, listChosenHere: false })
    expect(differing(original, there)).toEqual([])
    expect(there.product === original.product).toBe(true)
    expect(there.map === original.map).toBe(true)
  })

  it('measures something: a window that let this PC\'s list and remembered names rename its oligos at once would give another product and another assembly map', () => {
    const unfrozen = atOther({ fromFile: false, listChosenHere: false })
    expect(unfrozen.product === original.product, 'the other PC renames the oligos of the plan').toBe(false)
    expect(unfrozen.map === original.map).toBe(false)
  })

  it('names the oligos by the list of this PC once the user chooses a list tile in the window: the chosen list defines the names of the oligos it holds, the file\'s names stand for the rest', () => {
    const chosen = atOther({ fromFile: true, listChosenHere: true })
    // the list of this PC holds every new oligo: each is shown under its name there
    for (const [, name] of other.chosenListNames) expect(chosen.oligos.some((o) => o.name === name)).toBe(true)
    expect(chosen.product === original.product).toBe(false)
  })
})

describe('the list-level values go back into their stores with the parts', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  const state = states.find((s) => s.name === 'named-list-with-annotate-parts-off')!

  it('the name of the list and the setting of the whole list come back with the parts, their ids and their switches', () => {
    expect(state.document.list).toMatchObject({ name: 'Cassette design', annotateParts: false })
    restoreAssemblyParts(state.document.parts, state.document.list)
    expect(getAssemblyName()).toBe('Cassette design')
    expect(getAnnotateParts()).toBe(false)
    expect(getAssemblyParts().map((p) => p.id)).toEqual(state.document.parts.map((p) => p.id))
    expect(getAssemblyParts().every((p) => p.unmarked)).toBe(true)
    // both are kept beside the list in the program's storage (what a restart reads)
    resetAssemblyPartsCache()
    expect(getAssemblyName()).toBe('Cassette design')
    expect(getAnnotateParts()).toBe(false)
  })

  it('a part added afterwards follows the setting of the list, and the id it gets is after the highest of the restored ones', () => {
    restoreAssemblyParts(state.document.parts, state.document.list)
    const added = addAssemblyPart({ name: 'Later', sequence: 'ACGTACGT', source: 'x' })
    expect(added.unmarked).toBe(true)
    expect(Number(added.id.replace(/\D/g, ''))).toBeGreaterThan(Math.max(...state.document.parts.map((p) => Number(p.id.replace(/\D/g, '')))))
    // and with the setting on, a part added is annotated
    restoreAssemblyParts(state.document.parts, { name: '', annotateParts: true })
    expect(getAssemblyName()).toBe('')
    expect(addAssemblyPart({ name: 'Another', sequence: 'ACGTACGT', source: 'x' }).unmarked).toBeUndefined()
  })
})
