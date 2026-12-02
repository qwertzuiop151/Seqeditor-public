// States of the Golden Gate window for the tests of SAVED windows (`.seqgoldengate`, goldenGateDocument.ts), and the chain the window runs from the chosen plasmids to the text "Open product" writes.
// A plasmid is a record of the library index (`SearchRecord`) in a folder of this PC; the window chooses it by folder and path. Not used by the app.
//
//   ring-with-a-reversed-plasmid     four entries and a destination; one entry is stored as the reverse complement of its place in the ring
//   annotations-over-the-cut-edge    features with qualifiers, a joined feature (exons), a feature the cut takes a piece of and a primer it cuts in two
//   own-system-and-own-enzyme        a system of the user's own, with its overhangs named, cut with an enzyme this PC's library does not have under that name
//   stocks-backbone-and-reaction     the chosen parts carry the stock of their plasmid and the one backbone the user named; the settings of the reaction are changed (a total of 20 uL, 40 fmol of an insert, another tube of BsaI)
//   switches-on-the-chosen-parts     the chosen parts carry a switch of their own (a plasmid not written as a feature named after it) and fields the code does not know (a later one); the setting "Annotate parts" of the assembly is off
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import type { SearchFeature, SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { productFileName, productOf, type ProductData } from './assemble'
import { assemblyState } from './assemblyState'
import { backboneIdOfChosen, concsOfChosen, idsOfChosen, unmarkedIdsOfChosen, type ChosenPart } from './chosenParts'
import { partOf, recordId } from './fragmentIndex'
import { overhangLabel, overhangOrder, type OverhangSystem } from './overhangSystems'
import { reactionOfAssembly, type AssemblyReaction } from './reactionOfAssembly'
import { parseReactionOverrides, reactionSettingsOf, serializeReactionOverrides } from './reactionSettings'
import { BSAI, OH, dest, entry, filler, recordOfPart } from './syntheticParts'

export interface GoldenGateTestState {
  name: string
  /** The folders of the PC the state was made on, by identity (their numbers are the numbers of the records). */
  folders: string[]
  /** The records of the library index of those folders. */
  records: SearchRecord[]
  /** What the window holds as chosen, in the order they were chosen. */
  chosen: ChosenPart[]
  system: OverhangSystem
  enzyme: Enzyme
  /** The setting of the whole assembly "Annotate parts" (on where absent): the default of a plasmid chosen later; each chosen part carries its own switch. */
  annotateParts?: boolean
  productName: string
  /** The settings of the reaction the user changed, as the text a window keeps (reactionSettings.ts); '' or absent = none changed. */
  reaction?: string
}

const FOLDER = 'F:\\kit\\level0'
const chosenOf = (records: SearchRecord[], names: string[], extra: Record<string, Partial<ChosenPart> & Record<string, unknown>> = {}): ChosenPart[] =>
  names.map((n) => {
    const r = records.find((x) => x.displayName === n)!
    return { folder: FOLDER, rel: r.rel, ...(extra[n] ?? {}) } as ChosenPart
  })
const feat = (name: string, type: string, start: number, end: number, strand: 1 | -1 = 1, qualifiers: Record<string, string[]> = {}, extra: Partial<SearchFeature> = {}): SearchFeature => ({ name, type, start, end, strand, qualifiers, ...extra })

/** The plasmids of the first states: entry plasmids A..C between the overhangs of GreenGate and the destination that takes them. */
function kit(features: Record<string, SearchFeature[]> = {}, reverse: string[] = []): SearchRecord[] {
  const insA = filler(200, 11)
  const insB = filler(150, 12)
  const insC = filler(180, 13)
  const d = dest('dest', OH.A, OH.D, 5)
  const parts = [entry('A', OH.A, insA, OH.B, 21), entry('B', OH.B, insB, OH.C, 22), entry('C', OH.C, insC, OH.D, 23), d.part]
  return parts.map((p) => {
    const rec = recordOfPart(p, { rel: `${p.name}.gb`, displayName: `${p.name}.gb`, folderName: 'level0', features: features[p.name] ?? [] })
    return reverse.includes(p.name) ? { ...rec, sequence: revComp(rec.sequence), features: (features[p.name] ?? []).map((f) => ({ ...f })) } : rec
  })
}

const GREENGATE: OverhangSystem = { id: 'greengate', name: 'GreenGate', enzyme: 'BsaI', builtIn: true, placeholders: [], overhangs: [OH.A, OH.B, OH.C, OH.D].map((seq, i) => ({ seq, name: 'ABCD'[i] })) }

export function goldenGateTestStates(): GoldenGateTestState[] {
  const states: GoldenGateTestState[] = []

  // 1. one entry is stored the other way round
  {
    const records = kit({}, ['B'])
    states.push({ name: 'ring-with-a-reversed-plasmid', folders: [FOLDER], records, chosen: chosenOf(records, ['A.gb', 'B.gb', 'C.gb', 'dest.gb']), system: GREENGATE, enzyme: BSAI, productName: '' })
  }

  // 2. annotations: qualifiers, a joined feature, a feature across the cut edge, a primer cut in two
  {
    const sequenceOfA = kit()[0].sequence
    const site = sequenceOfA.indexOf('GGTCTC')
    const records = kit({
      A: [
        feat('geneA', 'CDS', site + 12, site + 120, 1, { product: ['protein A'], gene: ['gA'], note: ['a note with "quotes"'] }),
        feat('exonsA', 'CDS', site + 20, site + 160, -1, { product: ['two exons'] }, { locations: [{ start: site + 20, end: site + 60 }, { start: site + 100, end: site + 160 }] }),
        feat('acrossTheEdge', 'misc_feature', site - 30, site + 40, 1, { note: ['over the cut'] }),
        feat('oPrimer', 'primer_bind', site - 20, site + 6, 1),
      ],
      B: [feat('arrowB', 'CDS', 330, 460, 1, { product: ['both ends arrowed'] }, { arrowheadType: 'BOTH' })],
    })
    states.push({ name: 'annotations-over-the-cut-edge', folders: [FOLDER], records, chosen: chosenOf(records, ['A.gb', 'B.gb', 'C.gb', 'dest.gb']), system: GREENGATE, enzyme: BSAI, productName: 'Cassette 1' })
  }

  // 3. a system of the user's own, an enzyme this PC's library does not have under that name
  {
    const records = kit()
    const own: Enzyme = { ...BSAI, name: 'LabBsaI' }
    const system: OverhangSystem = { id: 'user-ab12', name: 'Lab level 0', enzyme: 'LabBsaI', overhangs: [{ seq: OH.A, name: 'start' }, { seq: OH.B, name: 'mid' }, { seq: OH.C, name: 'mid2' }, { seq: OH.D, name: 'end' }], placeholders: [{ name: 'myGene', protein: 'MKTAYIAKQRQISFVKSHFSRQ' }] }
    states.push({ name: 'own-system-and-own-enzyme', folders: [FOLDER], records, chosen: chosenOf(records, ['A.gb', 'B.gb', 'C.gb', 'dest.gb']), system, enzyme: own, productName: 'Lab product' })
  }

  // 4. fields of a chosen part that the code does not know
  {
    const records = kit({ A: [feat('geneA', 'CDS', 400, 520, 1, { product: ['x'] })] })
    states.push({
      name: 'switches-on-the-chosen-parts',
      folders: [FOLDER],
      records,
      chosen: chosenOf(records, ['A.gb', 'B.gb', 'C.gb', 'dest.gb'], { 'A.gb': { unmarked: true }, 'C.gb': { aLaterSwitch: 'kept', aLaterNumber: 7 } }),
      system: GREENGATE,
      enzyme: BSAI,
      annotateParts: false,
      productName: '',
    })
  }

  // 5. the stock of a plasmid, the backbone the user named and the settings of the reaction
  {
    const records = kit()
    states.push({
      name: 'stocks-backbone-and-reaction',
      folders: [FOLDER],
      records,
      chosen: chosenOf(records, ['A.gb', 'B.gb', 'C.gb', 'dest.gb'], { 'A.gb': { conc: 55 }, 'B.gb': { conc: 37.5 }, 'C.gb': { backbone: true } }),
      system: GREENGATE,
      enzyme: BSAI,
      productName: 'Volumes',
      reaction: serializeReactionOverrides({ totalUl: 20, insertFmol: 40, enzymeStocks: { bsai: 10 } }),
    })
  }
  return states
}

/**
 * What the window makes of the plasmids it holds: the assembly state (the ring), and the text "Open product" writes. The same chain as `GoldenGateView` runs (`useFragmentsAndAssembly` and
 * `openProduct`): the chosen parts by the ids of the lists, the records by id (a saved window's held ones over the folders' records), `partOf`, `assemblyState` with the system, the name as the product
 * file name, `productOf` with the labels of the system, the writer. A source guard pins the expressions to the view's.
 */
export function windowProduct(args: {
  chosen: readonly ChosenPart[]
  folders: readonly string[]
  records: readonly SearchRecord[]
  held?: readonly SearchRecord[]
  system: OverhangSystem
  enzyme: Enzyme
  productName: string
}): { text: string; name: string; product: ProductData; flipped: boolean[]; ringSites: number } | null {
  const byId = new Map([...args.records, ...(args.held ?? [])].map((r) => [recordId(r), r]))
  const parts = idsOfChosen(args.chosen, args.folders)
    .map((id) => byId.get(id))
    .filter((r): r is SearchRecord => !!r)
    .map(partOf)
  const state = assemblyState(parts, args.enzyme, args.system, [], new Set())
  if (!state.ring) return null
  const label = (o: string) => overhangLabel(args.system, o)
  const name = productFileName(args.productName, `Assembly of ${state.ring.placements.length} parts`)
  const product = productOf(state.ring, label, name, unmarkedIdsOfChosen(args.chosen, args.folders))
  return { text: genbankTextOfRebuilt({ ...product }), name, product, flipped: state.ring.placements.map((p) => p.flipped), ringSites: state.ring.sites }
}


/**
 * The reaction the window shows under the table of its parts: the ring the chosen plasmids close, the stocks and the backbone the user stated (fields of the chosen parts), the settings of the reaction as the
 * text the window keeps (reactionSettings.ts), and `reactionOfAssembly`. The same chain as `GoldenGateView` runs; a source guard pins the expressions to the view's. Null where no ring closes or the stock of
 * the enzyme is not known.
 */
export function windowReaction(args: {
  chosen: readonly ChosenPart[]
  folders: readonly string[]
  records: readonly SearchRecord[]
  held?: readonly SearchRecord[]
  system: OverhangSystem
  enzyme: Enzyme
  reaction: string
}): AssemblyReaction | null {
  const byId = new Map([...args.records, ...(args.held ?? [])].map((r) => [recordId(r), r]))
  const parts = idsOfChosen(args.chosen, args.folders)
    .map((id) => byId.get(id))
    .filter((r): r is SearchRecord => !!r)
    .map(partOf)
  const state = assemblyState(parts, args.enzyme, args.system, [], new Set())
  const settings = reactionSettingsOf(args.system.enzyme, parseReactionOverrides(args.reaction))
  if (!state.ring || !settings) return null
  return reactionOfAssembly(state.ring, overhangOrder(args.system), { backboneId: backboneIdOfChosen(args.chosen, args.folders), concOf: concsOfChosen(args.chosen, args.folders) }, settings)
}
