// A saved Custom cloning window (.seqcloning, cloningDocument.ts) is equal to the window it was saved from in everything downstream of it: the plan, and with it the product and the assembly map that
// the two buttons of the plan section write, the oligos and the notes in them. Eight states of the window (cloningDocumentTestStates.ts) are saved as text, read again from nothing but that text, and
// compared: the parts as the list stores them, the choices, the names given to the oligos, the plan as it was made, and the two texts byte for byte.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { storedFormOf } from './assemblyParts'
import {
  cloningDocumentOfPayload,
  cloningEmptyReason,
  cloningSnapshotOf,
  parseCloningDocument,
  partSignature,
  savedAskedKey,
  restoredPlanOf,
  savedJobOf,
  savedPlanOf,
  serializeCloningDocument,
  type CloningDocument,
} from './cloningDocument'
import { cloningTestStates, downstreamTexts } from './cloningDocumentTestStates'
import { isFailure } from './cloningTypes'

const states = cloningTestStates()

/** The question of the window as the key sees it, from a document: what the window computes from its own state when it is asked whether the plan it holds still answers it. */
const keyOf = (d: CloningDocument): string => savedAskedKey(d)

describe.each(states.map((s) => [s.name, s] as const))('the saved window %s', (_name, state) => {
  const original = state.document
  const text = serializeCloningDocument(original)
  // nothing but the text: no list, no oligo table, no setting
  const back = parseCloningDocument(text)
  const plan = original.plan!.outcome
  if (isFailure(plan)) throw new Error('the states hold plans')

  it('holds the parts as the list itself stores them, and every source construct once', () => {
    const file = JSON.parse(text)
    const stored = storedFormOf(original.parts)
    expect(file.parts).toEqual(JSON.parse(JSON.stringify(stored.stored)))
    expect(file.sources).toEqual(stored.sources)
    for (const s of Object.values(stored.sources)) expect(text.split(s.sequence).length - 1, 'a source construct is written once, however many parts were cut from it').toBe(1)
  })

  it('comes back with the same parts, choices, names and plan', () => {
    expect(back.parts).toEqual(original.parts)
    expect(back.method).toBe(original.method)
    expect(back.steps).toBe(original.steps)
    expect(back.enzymes).toEqual(original.enzymes)
    expect(back.overhangs).toEqual(original.overhangs)
    expect(back.junctionEnzymes).toEqual(original.junctionEnzymes)
    expect(back.overlapSides).toEqual(original.overlapSides)
    expect(back.list).toEqual(original.list)
    expect(back.oligoNames).toEqual(original.oligoNames)
    expect(back.plan?.outcome).toEqual(original.plan?.outcome)
    expect(back.plan?.options).toEqual(original.plan?.options)
    expect(back.plan?.extras).toEqual(original.plan?.extras)
  })

  it('gives back the question the planners were asked, with the existing oligos found at the ends of the parts', () => {
    const restored = restoredPlanOf(back)!
    expect(restored.job.parts).toEqual(state.job.parts)
    expect(restored.job.options).toEqual(state.job.options)
    expect(restored.meta).toEqual(original.parts)
    expect(restored.plan).toEqual(state.outcome)
  })

  it('gives, from the file alone, the very product and assembly map text that the window gives (Open product, Open assembly map)', () => {
    const before = downstreamTexts(plan, original.parts, original.list, original.oligoNames)
    const restored = restoredPlanOf(back)!
    if (isFailure(restored.plan)) throw new Error('the plan is stored')
    const after = downstreamTexts(restored.plan, back.parts, back.list, back.oligoNames)
    expect(after.name).toBe(before.name)
    expect(after.product === before.product, 'the product of the opened window is the product of the original').toBe(true)
    expect(after.map === before.map, 'the assembly map of the opened window is the assembly map of the original').toBe(true)
    expect(before.product.length).toBeGreaterThan(2000)
  })

  it('is asked the question it was saved with: the key that says the plan still answers is the same from the file as from the window', () => {
    expect(keyOf(back)).toBe(keyOf(original))
  })

  it('is the same file when it is saved again from what was read (a file opened and saved unchanged is not a different file)', () => {
    const again = JSON.parse(serializeCloningDocument(back))
    const first = JSON.parse(text)
    delete again.savedAt
    delete first.savedAt
    expect(again).toEqual(first)
  })

  it('signs the same from the file as from the window, so that an opened window is not unsaved', () => {
    const snap = (d: CloningDocument) => cloningSnapshotOf({ ...d, oligoNamesGiven: 0, listChosenHere: false })
    expect(JSON.stringify(snap(back))).toBe(JSON.stringify(snap(original)))
  })
})

describe('what the file keeps that the states do not show on their own', () => {
  it('keeps the name the list carried (the design it was handed over from), the default name of the product, and a file without the member reads as none', () => {
    const doc: CloningDocument = { ...states[0].document, list: { ...states[0].document.list, name: 'My design' } }
    expect(parseCloningDocument(serializeCloningDocument(doc)).list.name).toBe('My design')
    const withoutIt = JSON.parse(serializeCloningDocument(doc)) as { list: Record<string, unknown> }
    delete withoutIt.list.name
    expect(parseCloningDocument(JSON.stringify(withoutIt)).list.name).toBe('')
  })

  const find = (name: string) => states.find((s) => s.name === name)!

  it('the oligos of the tables that the plan used are in the plan, named as the table names them, and the oligos made are named as the user named them', () => {
    const used = find('typeIIS-two-step-existing-oligos').document.plan!.outcome
    if (isFailure(used)) throw new Error('plan')
    expect(used.primers.filter((p) => p.existing).map((p) => p.name).sort()).toEqual(['oLeft1', 'oRight1'])
    const back = parseCloningDocument(serializeCloningDocument(find('typeIIS-two-step-existing-oligos').document))
    const extras = back.plan!.extras.flatMap((e) => [e.fixedForwardName, e.fixedReverseName]).filter(Boolean)
    expect(extras.sort()).toEqual(['oLeft1', 'oRight1'])
    const named = find('chosen-overhang-and-names').document
    expect(Object.values(parseCloningDocument(serializeCloningDocument(named)).oligoNames).sort()).toEqual(['oDC9001', 'oDC9002', 'oDC9003'])
  })

  it('the oligos of the tables at the plain ends of a part (the Gibson planner uses them) travel in the plan: the part as the planners read it is rebuilt with them, and the plan uses one of them', () => {
    const state = find('gibson-two-step-existing-plain-oligos')
    const used = state.document.plan!.outcome
    if (isFailure(used)) throw new Error('plan')
    expect(used.primers.filter((p) => p.existing).map((p) => p.name)).toContain('oPlainStart')
    const back = parseCloningDocument(serializeCloningDocument(state.document))
    expect(back.plan!.extras.some((e) => e.plainForward && e.plainForwardName === 'oPlainStart')).toBe(true)
    expect(back.plan!.extras.some((e) => e.plainReverse)).toBe(true)
    expect(restoredPlanOf(back)!.job.parts).toEqual(state.job.parts)
  })

  it('a part keeps its strand, its switch and what the source annotates in it: the exons of a joined feature, the arrow, the qualifiers', () => {
    const reversed = parseCloningDocument(serializeCloningDocument(find('reversed-part').document)).parts
    expect(reversed.filter((p) => p.reversed).map((p) => p.name)).toEqual(['R2'])
    expect(reversed[1].annotations?.[0].strand).toBe(1) // the minus-strand feature of the source, mirrored with the part
    const unmarked = parseCloningDocument(serializeCloningDocument(find('unmarked-part').document)).parts
    expect(unmarked.map((p) => !!p.unmarked)).toEqual([true, true, false])
    const joined = parseCloningDocument(serializeCloningDocument(find('joined-feature-exons').document)).parts
    expect(joined.flatMap((p) => p.annotations ?? []).some((a) => (a.locations?.length ?? 0) > 1)).toBe(true)
    const across = parseCloningDocument(serializeCloningDocument(find('source-across-the-origin').document)).parts
    expect(across[0].template?.start).toBe(3300)
    expect(across[0].template!.start + across[0].sequence.length).toBeGreaterThan(across[0].template!.sequence.length)
    const arrowed = parseCloningDocument(serializeCloningDocument(find('reversed-part').document)).parts.flatMap((p) => p.annotations ?? [])
    expect(arrowed.some((a) => a.arrowheadType === 'BOTH')).toBe(true)
  })

  it('a choice for a junction, an enzyme for a junction and the carried short parts come back', () => {
    const chosen = parseCloningDocument(serializeCloningDocument(find('chosen-overhang-and-names').document))
    expect(Object.keys(chosen.overhangs)).toHaveLength(1)
    expect(Object.values(chosen.junctionEnzymes)).toEqual(['BsaI'])
    const carried = parseCloningDocument(serializeCloningDocument(find('typeIIS-carried-short-parts').document))
    const plan = carried.plan!.outcome
    if (isFailure(plan)) throw new Error('plan')
    expect(plan.parts.flatMap((s) => s.members ?? []).filter((m) => m.carried).map((m) => m.id).sort()).toEqual(['p2', 'p4'])
  })

  it('a window with a plan that failed keeps the failure, with its reason; a window with no plan keeps none', () => {
    const base = find('hybrid').document
    const failed = { ...base, plan: { outcome: { failed: true as const, reason: 'no plan: the parts do not fit', details: ['a detail'] }, options: base.plan!.options, extras: base.plan!.extras } }
    const back = parseCloningDocument(serializeCloningDocument(failed))
    expect(back.plan?.outcome).toEqual(failed.plan.outcome)
    expect(parseCloningDocument(serializeCloningDocument({ ...base, plan: null })).plan).toBeNull()
  })

  // 04.12.2026: a window saved by 2.17.13 held "no plan" for three parts that 2.17.14 plans, and kept holding it when an input was changed and changed back (the saved plan is the plan again for the saved
  // inputs). Nothing is made of a plan that failed, and the planners of a later version, or the oligo tables of another PC, may plan the same parts: only a PLAN is held, the window plans anew for a failure.
  it('a plan that FAILED is not held by the window: the file keeps it, the window does not restore it, so that the planners are asked again; a plan is held as before', () => {
    const base = find('hybrid').document
    const failed = { ...base, plan: { outcome: { failed: true as const, reason: 'no Type IIS + Gibson plan reproduces the construct', details: ['a detail'] }, options: base.plan!.options, extras: base.plan!.extras } }
    const back = parseCloningDocument(serializeCloningDocument(failed))
    expect(back.plan?.outcome).toEqual(failed.plan.outcome)
    expect(restoredPlanOf(back)).toBeNull()
    // the question the failed plan answered is still the file's (the parts as the planners read them, with the existing oligos they took, and the options)
    const held = restoredPlanOf(parseCloningDocument(serializeCloningDocument(base)))
    expect(held).not.toBeNull()
    expect(savedJobOf(back)).toEqual(held!.job)
    // no plan in the file, no question
    expect(savedJobOf(parseCloningDocument(serializeCloningDocument({ ...base, plan: null })))).toBeNull()
  })
})

describe('the plan the window keeps while it answers the question it was saved with', () => {
  const state = cloningTestStates().find((s) => s.name === 'chosen-overhang-and-names')!
  const doc = state.document
  const key = keyOf(doc)

  it('is still the answer where only things the planners are not asked change: a switch of a part, the oligo tables, the product name', () => {
    const switched = { ...doc, parts: doc.parts.map((p, i) => (i === 1 ? { ...p, unmarked: true } : p)) }
    // the switch is a field of the part that the planners are never given: the key does not see it, the guard does
    expect(keyOf(switched)).toBe(key)
    expect(partSignature(switched.parts[1])).not.toBe(partSignature(doc.parts[1]))
    expect(keyOf({ ...doc, list: { ...doc.list, productName: 'another name', name: 'another list' } })).toBe(key)
  })

  it('is no longer the answer where a part, the method, the steps, the enzymes or a choice changes', () => {
    expect(keyOf({ ...doc, parts: doc.parts.map((p, i) => (i === 0 ? { ...p, name: 'renamed' } : p)) })).not.toBe(key)
    expect(keyOf({ ...doc, parts: [...doc.parts].reverse() })).not.toBe(key)
    expect(keyOf({ ...doc, parts: doc.parts.slice(0, 3) })).not.toBe(key)
    expect(keyOf({ ...doc, method: 'gibson' })).not.toBe(key)
    expect(keyOf({ ...doc, steps: 'single' })).not.toBe(key)
    expect(keyOf({ ...doc, enzymes: ['BsaI'] })).not.toBe(key)
    expect(keyOf({ ...doc, enzymes: null })).not.toBe(key)
    expect(keyOf({ ...doc, overhangs: {} })).not.toBe(key)
    expect(keyOf({ ...doc, junctionEnzymes: {} })).not.toBe(key)
    // a base of a part, and the construct it was cut from
    expect(keyOf({ ...doc, parts: doc.parts.map((p, i) => (i === 2 ? { ...p, sequence: 'A' + p.sequence.slice(1) } : p)) })).not.toBe(key)
    expect(keyOf({ ...doc, parts: doc.parts.map((p, i) => (i === 2 ? { ...p, template: { ...p.template!, start: p.template!.start + 1 } } : p)) })).not.toBe(key)
  })
})

describe('the guard of unsaved work sees every field of a part and every choice, and nothing of the plan', () => {
  const doc = cloningTestStates()[0].document
  const snap = (d: CloningDocument, namesGiven = 0) => JSON.stringify(cloningSnapshotOf({ ...d, oligoNamesGiven: namesGiven, listChosenHere: false }))

  it('differs for a switch, a turned part, an annotation, a name, the order, a choice, the product name and a name given to an oligo', () => {
    const base = snap(doc)
    expect(snap({ ...doc, parts: doc.parts.map((p, i) => (i === 0 ? { ...p, unmarked: true } : p)) })).not.toBe(base)
    expect(snap({ ...doc, parts: doc.parts.map((p, i) => (i === 0 ? { ...p, reversed: true } : p)) })).not.toBe(base)
    expect(snap({ ...doc, parts: doc.parts.map((p, i) => (i === 0 ? { ...p, annotations: [] } : p)) })).not.toBe(base)
    expect(snap({ ...doc, parts: doc.parts.map((p, i) => (i === 0 ? { ...p, name: 'x' } : p)) })).not.toBe(base)
    expect(snap({ ...doc, parts: [...doc.parts].reverse() })).not.toBe(base)
    expect(snap({ ...doc, enzymes: null })).not.toBe(base)
    expect(snap({ ...doc, overhangs: { a: 'ACGT' } })).not.toBe(base)
    expect(snap({ ...doc, list: { ...doc.list, productName: 'x' } })).not.toBe(base)
    expect(snap({ ...doc, list: { ...doc.list, name: 'a list' } })).not.toBe(base)
    expect(snap({ ...doc, list: { ...doc.list, annotateParts: !doc.list.annotateParts } })).not.toBe(base)
    expect(snap(doc, 1)).not.toBe(base)
  })

  it('is the same for the same document, whatever plan it holds', () => {
    expect(snap({ ...doc, plan: null })).toBe(snap(doc))
  })

  it('says nothing can be saved where the list holds no part', () => {
    expect(cloningEmptyReason([])).toBe('The assembly contains no parts.')
    expect(cloningEmptyReason(doc.parts)).toBeNull()
  })
})

describe('a file that is not a saved Custom cloning window is refused, and the sentence says what was tested', () => {
  const doc = cloningTestStates()[0].document
  const file = () => JSON.parse(serializeCloningDocument(doc))
  const refused = (text: string) => {
    try {
      parseCloningDocument(text)
    } catch (e) {
      return (e as Error).message
    }
    return null
  }

  it('text that is not JSON, JSON of another format, a newer version', () => {
    expect(refused('LOCUS test 12 bp')).toBe('The file is not a Custom cloning file (.seqcloning).')
    expect(refused(JSON.stringify({ format: 'seqeditor-alignment', version: 1 }))).toBe('The file is not a Custom cloning file (.seqcloning).')
    expect(refused('[1,2]')).toBe('The file is not a Custom cloning file (.seqcloning).')
    expect(refused(JSON.stringify({ ...file(), version: 2 }))).toBe('The Custom cloning file was saved by a newer version (format 2).')
  })

  it('a part without bases, a part whose source construct is missing, two parts with one id', () => {
    const noBases = file()
    noBases.parts[0].sequence = 'ACGT1'
    expect(refused(JSON.stringify(noBases))).toBe('The Custom cloning file is incomplete (a part has no bases).')
    const noSource = file()
    noSource.sources = {}
    expect(refused(JSON.stringify(noSource))).toMatch(/^The Custom cloning file is incomplete \(the construct that the part .+ was taken from is missing\)\.$/)
    const twice = file()
    twice.parts[1].id = twice.parts[0].id
    expect(refused(JSON.stringify(twice))).toBe('The Custom cloning file is incomplete (two parts have the same id).')
    const noParts = file()
    delete noParts.parts
    expect(refused(JSON.stringify(noParts))).toBe('The Custom cloning file is incomplete (parts missing).')
  })

  it('a method or a choice that is none, a plan that names a part the file does not hold', () => {
    const method = file()
    method.method = 'ligation'
    expect(refused(JSON.stringify(method))).toBe('The Custom cloning file is incomplete (method or steps missing).')
    const choices = file()
    choices.overhangs = { a: 1 }
    expect(refused(JSON.stringify(choices))).toBe('The Custom cloning file is incomplete (choices).')
    const stranger = file()
    stranger.plan.outcome.parts[0].members[0].id = 'no-such-part'
    expect(refused(JSON.stringify(stranger))).toBe('The Custom cloning file is incomplete (plan: it names a part that the file does not hold).')
    const noPrimers = file()
    delete noPrimers.plan.outcome.primers
    expect(refused(JSON.stringify(noPrimers))).toBe('The Custom cloning file is incomplete (plan: primers).')
    const oligoEnds = file()
    oligoEnds.plan.extras = oligoEnds.plan.extras.slice(1)
    expect(refused(JSON.stringify(oligoEnds))).toBe('The Custom cloning file is incomplete (plan: the oligos at the ends of the parts).')
  })

  it('the list-level values are ONE named block next to the parts (the product name is a member of it, never a field of the top level); a missing block is refused, a missing member reads as its default, a member of another type is refused', () => {
    const f = file()
    expect(Object.keys(f)).toEqual(['format', 'version', 'savedAt', 'parts', 'sources', 'list', 'method', 'steps', 'enzymes', 'overhangs', 'junctionEnzymes', 'oligoNames', 'plan'])
    expect(f.list).toEqual(doc.list)
    expect(f.productName).toBeUndefined()
    // revised 29.11.2026: a file without the block is a file of an EARLIER version (this writer always writes it): it used to be called "incomplete (list)", which is what a person saw when an old file of the same name was opened
    // after a new one had been saved
    const noBlock = file()
    delete noBlock.list
    expect(refused(JSON.stringify(noBlock))).toBe('The Custom cloning file was saved by an earlier version of the program and cannot be opened.')
    const notObject = file()
    notObject.list = 'x'
    expect(refused(JSON.stringify(notObject))).toBe('The Custom cloning file is incomplete (list).')
    const noMember = file()
    noMember.list = {}
    expect(parseCloningDocument(JSON.stringify(noMember)).list).toEqual({ name: '', annotateParts: true, productName: '' })
    const wrongType = file()
    wrongType.list.productName = 5
    expect(refused(JSON.stringify(wrongType))).toBe('The Custom cloning file is incomplete (list: productName).')
    const wrongFlag = file()
    wrongFlag.list.annotateParts = 'off'
    expect(refused(JSON.stringify(wrongFlag))).toBe('The Custom cloning file is incomplete (list: annotateParts).')
  })

  it('the payload of a window that starts empty holds no document', () => {
    expect(cloningDocumentOfPayload({})).toBeUndefined()
    expect(cloningDocumentOfPayload(undefined)).toBeUndefined()
    expect(cloningDocumentOfPayload({ document: doc })).toBe(doc)
  })
})

describe('the side of a Gibson overlap, chosen at a junction, is kept by the file (issue #241)', () => {
  const state = states.find((s) => s.name === 'gibson-overlap-side-chosen')!
  const original = state.document
  const text = serializeCloningDocument(original)
  const back = parseCloningDocument(text)
  const [key, side] = Object.entries(original.overlapSides ?? {})[0]
  const junctionOf = (d: CloningDocument) => {
    const plan = d.plan!.outcome
    if (isFailure(plan)) throw new Error('the state holds a plan')
    return plan.junctions.find((j) => j.afterPart === 1)!
  }

  it('writes the side under the two ids of the neighbouring parts, and the plan of the file has the overlap on that side', () => {
    expect(key).toBe(`${original.parts[1].id}|${original.parts[2].id}`)
    expect(['left', 'right']).toContain(side)
    expect(JSON.parse(text).overlapSides).toEqual({ [key]: side })
    expect(back.overlapSides).toEqual({ [key]: side })
    expect(junctionOf(original).overlapOn).toBe(side)
    expect(junctionOf(back).overlapOn).toBe(side)
    // the choice is part of the question the planners were asked: a side other than the plan would have made without it
    const options = restoredPlanOf(back)!.job.options.gibson
    expect(Object.values(options?.overlapOn ?? {})).toEqual([side])
  })

  it('is another question than the same window without the choice, so that a plan made without it is asked again', () => {
    const without: CloningDocument = { ...original, overlapSides: {} }
    expect(keyOf(original)).not.toBe(keyOf(without))
    expect(keyOf(back)).toBe(keyOf(original))
  })

  it('counts as a change when it changes, and a file without the member (written before the choice existed) reads as none', () => {
    const snap = (d: CloningDocument) => cloningSnapshotOf({ ...d, oligoNamesGiven: 0, listChosenHere: false })
    expect(JSON.stringify(snap({ ...original, overlapSides: {} }))).not.toBe(JSON.stringify(snap(original)))
    const old = JSON.parse(text) as Record<string, unknown>
    delete old.overlapSides
    expect(parseCloningDocument(JSON.stringify(old)).overlapSides).toEqual({})
    // a window with no choice writes no member either: a file of a window that never had one is the file it was
    expect(JSON.parse(serializeCloningDocument({ ...original, overlapSides: {} })).overlapSides).toBeUndefined()
  })

  it('refuses a member that is not a table of choices, by the word of the other choices', () => {
    const wrong = JSON.parse(text) as Record<string, unknown>
    wrong.overlapSides = [side]
    expect(() => parseCloningDocument(JSON.stringify(wrong))).toThrow('The Custom cloning file is incomplete (choices).')
  })
})

describe('the window as the plan section writes it, and the file as the list stores it, stay one definition', () => {
  const src = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

  it('the file does not name a field of a part: every field travels through the stored form of the list (a switch added to a part later is saved without a change here)', () => {
    const code = src('./cloningDocument.ts').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n')
    // (the template of a part is named where the planners' part is made from it: that is the question of the plan, not a field the file stores)
    for (const field of ['unmarked', 'reversed', '.annotations', 'sourceKey', 'rev:', 'um:']) expect(code, `cloningDocument.ts names ${field}`).not.toContain(field)
    expect(code).toContain('storedFormOf')
    expect(code).toContain('partsOfStoredForm')
  })

  it('"Open product" and "Open assembly map" make their text as downstreamTexts does (a change of the window that the test helper does not follow fails here)', () => {
    const view = src('./PlanResult.tsx')
    expect(view).toContain('api.openFile(`${name}.gb`, genbankTextOfRebuilt({ ...productOfPlan(plan, name, named, parts) }), { enzymes: enzymesOfPlan(plan) })')
    expect(view).toContain('api.openFile(`${name} assembly map.gb`, genbankTextOfRebuilt({ ...assemblyMapOfPlan(plan, `${name} assembly map`, parts) }), { enzymes: enzymesOfPlan(plan) })')
    expect(view).toContain('const name = productNameOf(productName, listName, parts.length)')
    expect(view).toContain('const named = useMemo(() => oligosOfPlan(plan, name), [plan, name])')
  })

  it('a plan is saved only where it belongs to the list: a plan of other parts, or of another number of parts, is not', () => {
    const state = cloningTestStates()[0]
    const planned = { plan: state.outcome, job: state.job, meta: state.document.parts }
    expect(savedPlanOf(planned, state.document.parts)).not.toBeNull()
    expect(savedPlanOf(planned, state.document.parts.slice(1))).toBeNull()
    expect(savedPlanOf({ ...planned, meta: [...state.document.parts].reverse() }, state.document.parts)).toBeNull()
    expect(savedPlanOf(null, state.document.parts)).toBeNull()
  })
})
