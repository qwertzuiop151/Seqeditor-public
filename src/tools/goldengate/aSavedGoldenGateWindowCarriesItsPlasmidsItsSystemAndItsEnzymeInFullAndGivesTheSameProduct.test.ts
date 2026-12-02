// A saved Golden Gate window (.seqgoldengate, goldenGateDocument.ts) is equal to the window it was saved from in everything downstream of it: the ring the chosen plasmids close and the text "Open product"
// writes. The plasmids are in the file as records, not as paths into folders: the window opened from the text alone, on a PC with no folder and no setting, gives the same product byte for byte.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { idsOfChosen } from './chosenParts'
import {
  foldersWithSaved,
  goldenGateDocumentOfPayload,
  goldenGateEmptyReason,
  goldenGateSnapshotOf,
  parseGoldenGateDocument,
  recordsOfSaved,
  savedPlasmidsOf,
  serializeGoldenGateDocument,
  type GoldenGateDocument,
} from './goldenGateDocument'
import { goldenGateTestStates, windowProduct, windowReaction, type GoldenGateTestState } from './goldenGateDocumentTestStates'
import { recordId, recordName } from './fragmentIndex'

const states = goldenGateTestStates()
const documentOf = (s: GoldenGateTestState): GoldenGateDocument => {
  const byId = new Map(s.records.map((r) => [recordId(r), r]))
  return { plasmids: savedPlasmidsOf(s.chosen, s.folders, (id) => byId.get(id)), system: s.system, enzyme: s.enzyme, list: { annotateParts: s.annotateParts ?? true, productName: s.productName, reaction: s.reaction ?? '' } }
}
/** The window opened from nothing but the text: no folder of its own, so its folders are those of the saved plasmids. */
const openedFrom = (text: string) => {
  const doc = parseGoldenGateDocument(text)
  const folders = foldersWithSaved([], doc.plasmids)
  const held = recordsOfSaved(doc.plasmids, folders)
  return { doc, folders, held, product: windowProduct({ chosen: doc.plasmids.map((p) => p.chosen), folders, records: [], held, system: doc.system, enzyme: doc.enzyme!, productName: doc.list.productName }) }
}

describe.each(states.map((s) => [s.name, s] as const))('the saved window %s', (_name, state) => {
  const doc = documentOf(state)
  const text = serializeGoldenGateDocument(doc)
  const original = windowProduct({ chosen: state.chosen, folders: state.folders, records: state.records, system: state.system, enzyme: state.enzyme, productName: state.productName })!

  it('holds every chosen plasmid in full, in the order they were chosen, with the chosen part as the window held it', () => {
    expect(doc.plasmids).toHaveLength(4)
    expect(doc.plasmids.map((p) => p.chosen.rel)).toEqual(state.chosen.map((c) => c.rel))
    const back = parseGoldenGateDocument(text)
    expect(back.plasmids.map((p) => p.chosen)).toEqual(state.chosen)
    state.records.forEach((r, i) => {
      expect(back.plasmids[i].record.sequence).toBe(r.sequence)
      expect(back.plasmids[i].record.circular).toBe(r.circular)
      expect(back.plasmids[i].record.features).toEqual(r.features)
    })
  })

  it('comes back with the system and the enzyme exactly as they were', () => {
    const back = parseGoldenGateDocument(text)
    expect(back.system).toEqual(state.system)
    expect(back.enzyme).toEqual(state.enzyme)
    expect(back.list).toEqual({ annotateParts: state.annotateParts ?? true, productName: state.productName, reaction: state.reaction ?? '' })
  })

  it('gives, with no folder and no setting of this PC, the very text that "Open product" writes in the original window', () => {
    const opened = openedFrom(text)
    expect(opened.product).not.toBeNull()
    expect(opened.product!.name).toBe(original.name)
    expect(opened.product!.text === original.text, 'the product of the opened window is the product of the original').toBe(true)
    expect(opened.product!.flipped).toEqual(original.flipped)
    expect(opened.product!.ringSites).toBe(original.ringSites)
    expect(original.text.length).toBeGreaterThan(1500)
  })

  it('is the same file when it is saved again from what was read', () => {
    const again = JSON.parse(serializeGoldenGateDocument(parseGoldenGateDocument(text)))
    const first = JSON.parse(text)
    delete again.savedAt
    delete first.savedAt
    expect(again).toEqual(first)
  })

  it('signs the same from the file as from the window, so that an opened window is not unsaved', () => {
    const opened = openedFrom(text)
    const sign = (d: GoldenGateDocument) => JSON.stringify(goldenGateSnapshotOf(d.plasmids, d.system, d.list))
    expect(sign(opened.doc)).toBe(sign(doc))
  })
})

describe('what the file keeps that the states do not show on their own', () => {
  const find = (name: string) => states.find((s) => s.name === name)!

  it('a plasmid stored the other way round is a reversed part of the ring, in the opened window as in the original', () => {
    const s = find('ring-with-a-reversed-plasmid')
    const opened = openedFrom(serializeGoldenGateDocument(documentOf(s)))
    expect(opened.product!.flipped.some(Boolean)).toBe(true)
  })

  it('the annotations of a plasmid come back with their qualifiers, the exons of a joined feature and the arrow, and the product carries them', () => {
    const s = find('annotations-over-the-cut-edge')
    const doc = parseGoldenGateDocument(serializeGoldenGateDocument(documentOf(s)))
    const features = doc.plasmids[0].record.features
    expect(features.find((f) => f.name === 'exonsA')?.locations).toHaveLength(2)
    expect(features.find((f) => f.name === 'geneA')?.qualifiers.note).toEqual(['a note with "quotes"'])
    expect(doc.plasmids[1].record.features[0].arrowheadType).toBe('BOTH')
    const opened = openedFrom(serializeGoldenGateDocument(documentOf(s)))
    const names = opened.product!.product.features.map((f) => f.name)
    expect(names).toContain('geneA')
    expect(opened.product!.product.features.find((f) => f.name === 'exonsA')?.locations).toHaveLength(2)
    expect(opened.product!.text).toContain('a note with ""quotes""')
  })

  it('a system of the user\'s own and an enzyme this PC does not know under that name are in the file, not looked up', () => {
    const s = find('own-system-and-own-enzyme')
    const text = serializeGoldenGateDocument(documentOf(s))
    const doc = parseGoldenGateDocument(text)
    expect(doc.system.id).toBe('user-ab12')
    expect(doc.system.overhangs.map((o) => o.name)).toEqual(['start', 'mid', 'mid2', 'end'])
    expect(doc.system.placeholders).toEqual([{ name: 'myGene', protein: 'MKTAYIAKQRQISFVKSHFSRQ' }])
    expect(doc.enzyme?.name).toBe('LabBsaI')
    expect(openedFrom(text).product!.product.features[0].notes.note[0]).toContain('start-mid')
  })

  it('the switch of a plasmid and the setting "Annotate parts" of the assembly come back: the product of the opened window carries a feature named after the plasmids that are switched on and none after the one that is switched off, as the original does', () => {
    const s = find('switches-on-the-chosen-parts')
    const text = serializeGoldenGateDocument(documentOf(s))
    const doc = parseGoldenGateDocument(text)
    expect(doc.list.annotateParts).toBe(false)
    expect(doc.plasmids[0].chosen.unmarked).toBe(true)
    const opened = openedFrom(text)
    const original = windowProduct({ chosen: s.chosen, folders: s.folders, records: s.records, system: s.system, enzyme: s.enzyme, productName: s.productName })!
    expect(opened.product!.text === original.text).toBe(true)
    // the switch is measured: with every plasmid switched on the product is another text, and the plasmid of the switch has a feature named after it
    const allOn = windowProduct({ chosen: s.chosen.map((c) => ({ ...c, unmarked: undefined })), folders: s.folders, records: s.records, system: s.system, enzyme: s.enzyme, productName: s.productName })!
    expect(allOn.text === original.text).toBe(false)
    const plasmidName = recordName({ displayName: doc.plasmids[0].record.displayName } as Parameters<typeof recordName>[0])
    const named = (names: string[]) => names.includes(plasmidName)
    expect(named(allOn.product.features.map((f) => f.name))).toBe(true)
    expect(named(original.product.features.map((f) => f.name))).toBe(false)
  })

  it('fields of a chosen part that the code does not know travel with it', () => {
    const s = find('switches-on-the-chosen-parts')
    const doc = parseGoldenGateDocument(serializeGoldenGateDocument(documentOf(s)))
    expect(doc.plasmids[0].chosen).toMatchObject({ unmarked: true })
    expect(doc.plasmids[2].chosen).toMatchObject({ aLaterSwitch: 'kept', aLaterNumber: 7 })
  })

  it('the folders of a saved plasmid are information: a plasmid of the same file in this PC\'s folders has the same id, one that is not there has a number of its own', () => {
    const s = find('ring-with-a-reversed-plasmid')
    const doc = documentOf(s)
    // the same folder on this PC: the ids of the lists name the same file as the saved plasmid does
    expect(foldersWithSaved([FOLDER_OF(s)], doc.plasmids)).toEqual([FOLDER_OF(s)])
    expect(idsOfChosen(doc.plasmids.map((p) => p.chosen), foldersWithSaved([FOLDER_OF(s)], doc.plasmids))).toEqual(s.records.map(recordId))
    // another PC: no such folder; the saved plasmids' folder follows the folders it has
    expect(foldersWithSaved(['D:\\other'], doc.plasmids)).toEqual(['D:\\other', FOLDER_OF(s)])
    const held = recordsOfSaved(doc.plasmids, foldersWithSaved(['D:\\other'], doc.plasmids))
    expect(held.map((r) => r.folderIdx)).toEqual([1, 1, 1, 1])
    expect(idsOfChosen(doc.plasmids.map((p) => p.chosen), foldersWithSaved(['D:\\other'], doc.plasmids))).toEqual(held.map(recordId))
  })

  it('a chosen part whose plasmid is not among the records is no part of the assembly on screen, and is not saved', () => {
    const s = find('ring-with-a-reversed-plasmid')
    const byId = new Map(s.records.slice(0, 3).map((r) => [recordId(r), r]))
    expect(savedPlasmidsOf(s.chosen, s.folders, (id) => byId.get(id))).toHaveLength(3)
  })

  it('says nothing can be saved where no plasmid is chosen', () => {
    expect(goldenGateEmptyReason([])).toBe('The assembly contains no plasmids.')
    expect(goldenGateEmptyReason(documentOf(states[0]).plasmids)).toBeNull()
  })

  it('the guard sees a plasmid chosen or removed, a plasmid whose bases or annotations differ, the system and the product name', () => {
    const s = find('annotations-over-the-cut-edge')
    const doc = documentOf(s)
    const sign = (d: Pick<GoldenGateDocument, 'plasmids' | 'system' | 'list'>) => JSON.stringify(goldenGateSnapshotOf(d.plasmids, d.system, d.list))
    const base = sign(doc)
    expect(sign({ ...doc, plasmids: doc.plasmids.slice(1) })).not.toBe(base)
    expect(sign({ ...doc, plasmids: [...doc.plasmids].reverse() })).not.toBe(base)
    expect(sign({ ...doc, plasmids: doc.plasmids.map((p, i) => (i === 0 ? { ...p, record: { ...p.record, sequence: 'A' + p.record.sequence.slice(1) } } : p)) })).not.toBe(base)
    expect(sign({ ...doc, plasmids: doc.plasmids.map((p, i) => (i === 0 ? { ...p, record: { ...p.record, features: [] } } : p)) })).not.toBe(base)
    expect(sign({ ...doc, plasmids: doc.plasmids.map((p, i) => (i === 1 ? { ...p, chosen: { ...p.chosen, unmarked: true } as typeof p.chosen } : p)) })).not.toBe(base)
    expect(sign({ ...doc, system: { ...doc.system, name: 'other' } })).not.toBe(base)
    expect(sign({ ...doc, list: { ...doc.list, productName: 'x' } })).not.toBe(base)
    expect(sign({ ...doc, list: { ...doc.list, annotateParts: !doc.list.annotateParts } })).not.toBe(base)
  })
})

const FOLDER_OF = (s: GoldenGateTestState): string => s.folders[0]

describe('a file that is not a saved Golden Gate window is refused, and the sentence says what was tested', () => {
  const text = serializeGoldenGateDocument(documentOf(states[0]))
  const file = () => JSON.parse(text)
  const refused = (t: string) => {
    try {
      parseGoldenGateDocument(t)
    } catch (e) {
      return (e as Error).message
    }
    return null
  }

  it('text that is not JSON, JSON of another format, a newer version', () => {
    expect(refused('LOCUS x')).toBe('The file is not a Modular cloning file (.seqgoldengate).')
    expect(refused(JSON.stringify({ format: 'seqeditor-custom-cloning', version: 1 }))).toBe('The file is not a Modular cloning file (.seqgoldengate).')
    expect(refused(JSON.stringify({ ...file(), version: 3 }))).toBe('The Modular cloning file was saved by a newer version (format 3).')
  })

  it('no plasmids, a plasmid without bases, an annotation that cannot be read, a system or an enzyme that is missing', () => {
    const none = file()
    delete none.plasmids
    expect(refused(JSON.stringify(none))).toBe('The Modular cloning file is incomplete (plasmids missing).')
    const noBases = file()
    noBases.plasmids[1].record.sequence = ''
    expect(refused(JSON.stringify(noBases))).toMatch(/^The Modular cloning file is incomplete \(the plasmid .+ has no bases\)\.$/)
    const noRecord = file()
    delete noRecord.plasmids[0].record
    expect(refused(JSON.stringify(noRecord))).toBe('The Modular cloning file is incomplete (a plasmid is not there).')
    const feature = file()
    feature.plasmids[0].record.features = [{ name: 'x', type: 'CDS', start: 'a', end: 3, strand: 1, qualifiers: {} }]
    expect(refused(JSON.stringify(feature))).toMatch(/^The Modular cloning file is incomplete \(an annotation of .+ cannot be read\)\.$/)
    const noSystem = file()
    delete noSystem.system
    expect(refused(JSON.stringify(noSystem))).toBe('The Modular cloning file is incomplete (the overhang system).')
    const badEnzyme = file()
    badEnzyme.enzyme = { name: 'x' }
    expect(refused(JSON.stringify(badEnzyme))).toBe('The Modular cloning file is incomplete (the enzyme).')
  })

  it('the list-level values are ONE named block next to the plasmids (the product name is a member of it, never a field of the top level); a missing block is refused, a missing member reads as its default, a member of another type is refused', () => {
    const f = file()
    expect(Object.keys(f)).toEqual(['format', 'version', 'savedAt', 'plasmids', 'list', 'system', 'enzyme'])
    expect(f.list).toEqual({ annotateParts: true, productName: documentOf(states[0]).list.productName, reaction: '' })
    expect(f.productName).toBeUndefined()
    const noBlock = file()
    delete noBlock.list
    // revised 29.11.2026: a file without the block is a file of an EARLIER version (this writer always writes it), not an incomplete file of this one
    expect(refused(JSON.stringify(noBlock))).toBe('The Modular cloning file was saved by an earlier version of the program and cannot be opened.')
    const noMember = file()
    noMember.list = {}
    expect(parseGoldenGateDocument(JSON.stringify(noMember)).list).toEqual({ annotateParts: true, productName: '', reaction: '' })
    const wrongType = file()
    wrongType.list.productName = false
    expect(refused(JSON.stringify(wrongType))).toBe('The Modular cloning file is incomplete (list: productName).')
    const wrongFlag = file()
    wrongFlag.list.annotateParts = 'off'
    expect(refused(JSON.stringify(wrongFlag))).toBe('The Modular cloning file is incomplete (list: annotateParts).')
  })

  it('a file without an enzyme holds the system and none (an enzyme that was unknown to the window)', () => {
    const unknown = file()
    unknown.enzyme = null
    expect(parseGoldenGateDocument(JSON.stringify(unknown)).enzyme).toBeNull()
  })

  it('the payload of a window that starts empty holds no document', () => {
    expect(goldenGateDocumentOfPayload({})).toBeUndefined()
    expect(goldenGateDocumentOfPayload({ document: parseGoldenGateDocument(text) })?.plasmids).toHaveLength(4)
  })
})

describe('the chain the window runs, and the file as the chosen parts are kept, stay one definition', () => {
  const src = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

  it('"Open product" makes its text as windowProduct does (a change of the window that the helper does not follow fails here)', () => {
    const view = src('./GoldenGateView.tsx')
    expect(view).toContain('const name = productFileName(productName, `Assembly of ${state.ring.placements.length} parts`)')
    expect(view).toContain('const product = productOf(state.ring, label, name')
    expect(view).toContain('onOpenFile(`${name}.gb`, genbankTextOfRebuilt({ ...product }), { enzymes: enzyme ? [enzyme.name] : [] })')
    const hook = src('./useFragmentsAndAssembly.ts')
    expect(hook).toContain('selectedIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r).map(partOf)')
    expect(hook).toContain('assemblyState(selectedParts, enzyme, system, fragments, containerIds)')
  })

  it('the file does not name a field of a chosen part: the part travels as an object, whatever a switch gives it later', () => {
    const code = src('./goldenGateDocument.ts').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n')
    for (const field of ['unmarked', 'backbone']) expect(code, `goldenGateDocument.ts names ${field}`).not.toContain(field)
    // the setting of the whole assembly is a member of the block `list`, the switch of a plasmid is a field of its chosen part: the file names the first and never the second
    expect(code).toContain('annotateParts')
  })
})

describe('the pipetting volumes of a saved window', () => {
  const state = states.find((s) => s.name === 'stocks-backbone-and-reaction')!
  const doc = documentOf(state)
  const text = serializeGoldenGateDocument(doc)

  it('are the same from the file as from the window: the stocks and the backbone travel with the chosen parts, the settings in the block `list`', () => {
    const opened = openedFrom(text)
    const original = windowReaction({ chosen: state.chosen, folders: state.folders, records: state.records, system: state.system, enzyme: state.enzyme, reaction: doc.list.reaction })!
    const again = windowReaction({ chosen: opened.doc.plasmids.map((p) => p.chosen), folders: opened.folders, records: [], held: opened.held, system: opened.doc.system, enzyme: opened.doc.enzyme!, reaction: opened.doc.list.reaction })!
    expect(original).not.toBeNull()
    expect(again.backbone).toEqual(original.backbone)
    expect(again.calc).toEqual(original.calc)
  })

  it('carry what the user stated, and nothing the default would say', () => {
    const r = windowReaction({ chosen: state.chosen, folders: state.folders, records: state.records, system: state.system, enzyme: state.enzyme, reaction: doc.list.reaction })!
    expect(r.backbone).toEqual({ partId: expect.stringContaining('C.gb'), by: 'chosen' })
    expect(r.calc.totalUl).toBe(20)
    const row = (name: string) => r.calc.rows.find((x) => x.piece.name === name)!
    expect(row('C').fmol).toBe(25)
    expect(row('A').fmol).toBe(40)
    expect(row('A').piece.concNgPerUl).toBe(55)
    expect(row('B').piece.concNgPerUl).toBe(37.5)
    expect(row('dest').piece.concNgPerUl).toBe(100)
    expect(r.calc.mix.find((m) => m.key === 'enzyme')!.ul).toBeCloseTo(5 / 10, 9) // another tube of BsaI: 10 U/uL
  })

  it('make a window that is changed in any of them a window that is unsaved', () => {
    const sign = (d: Pick<GoldenGateDocument, 'plasmids' | 'system' | 'list'>) => JSON.stringify(goldenGateSnapshotOf(d.plasmids, d.system, d.list))
    expect(sign({ ...doc, list: { ...doc.list, reaction: '' } })).not.toBe(sign(doc))
    const withStock = { ...doc, plasmids: doc.plasmids.map((p) => (p.chosen.conc === 55 ? { ...p, chosen: { ...p.chosen, conc: 56 } } : p)) }
    expect(sign(withStock)).not.toBe(sign(doc))
    const withoutBackbone = { ...doc, plasmids: doc.plasmids.map((p) => ({ ...p, chosen: { ...p.chosen, backbone: undefined } })) }
    expect(sign(withoutBackbone)).not.toBe(sign(doc))
  })

  it('are made in the window by the expressions the helper uses (a change of the window that the helper does not follow fails here)', () => {
    const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
    expect(view).toContain('const concOf = useMemo(() => concsOfChosen(selected, recordFolders), [selected, recordFolders])')
    expect(view).toContain('const backboneId = useMemo(() => backboneIdOfChosen(selected, recordFolders), [selected, recordFolders])')
    expect(view).toContain("reactionSettingsOf(system?.enzyme ?? '', reactionOverrides)")
    expect(view).toContain('reactionOfAssembly(state.ring, order, { backboneId, concOf }, reactionSettings)')
    expect(view).toContain('list: { annotateParts, productName, reaction: reactionText } })')
  })
})
