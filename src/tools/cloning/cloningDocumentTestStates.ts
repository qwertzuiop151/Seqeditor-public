// States of the Custom cloning window for the tests and the gate of SAVED windows (`.seqcloning`, cloningDocument.ts). Each is a window as a user leaves it: parts taken from maps the way "Add to
// assembly" takes them (`partOfSequenceData`: the whole source as the PCR template, the annotations that lie in the range), the choices of the window, the existing oligos of an oligo table, and the plan
// the planners give for exactly that question, made as the window makes it (`CloningView`: the part as the planners read it with the oligos found at its ends, the options of the method). Not used by the app.
//
// What each state is for (the downstream surface of a window: Open product, Open assembly map, the oligos, the notes in them):
//   typeIIS-two-step-existing-oligos  Type IIS in two steps; two oligos of a table are used as outer primers of the first step and keep their names (only the Type IIS planners take existing oligos: gibsonPlan.ts reads none); the list starts at P2
//   (the states reversed-part, unmarked-part and source-across-the-origin are Gibson)
//   typeIIS-carried-short-parts     Type IIS; a ribosome binding site and a terminator are carried in the primers of their neighbours
//   hybrid                          the hybrid plan (Type IIS arcs, Gibson between them)
//   reversed-part                   a part turned round (bases, template and annotations mirrored), on a circular source
//   unmarked-part                   a part taken from a feature and a part of a plain selection, both switched not to be written as a feature of their own
//   joined-feature-exons            a CDS with introns: the parts hold its exons
//   source-across-the-origin        a part cut across the origin of a circular source, with a feature over the origin
//   chosen-overhang-and-names       one pot; an overhang chosen for a junction, an enzyme chosen for a junction, a product name, names given to the new oligos
//   gibson-overlap-side-chosen      Gibson; the overlap of one junction put on the other of its two neighbouring amplicons than the plan chose (issue #241), so that the other amplicon carries no tail there
//   typeIIS-part-carried-half-on-each-neighbour, gibson-part-carried-half-on-each-neighbour   a 100 bp part that stands twice in its source (no unique primer): carried half on the primer of each neighbour, a feature across the cut
//   typeIIS-part-made-by-overlap-extension, gibson-part-made-by-overlap-extension           a part made from tiles and amplified with its outer primers (the part of the list has chosen "Overlap extension")
//   typeIIS-part-made-from-annealed-oligos                                                  a part made from two annealed oligos that present the overhangs of its neighbours (no PCR)
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import type { Oligo } from '../../io/oligoMatch'
import { revComp } from '../../util/dna'
import { partOfSequenceData } from './addToAssembly'
import { reversedPart, type AssemblyPart } from './assemblyParts'
import { assemblyMapOfPlan } from './assemblyMap'
import { NO_LIST_NAMES, savedPlanOf, type CloningDocument, type CloningListBlock, type CloningSteps } from './cloningDocument'
import { runCloningPlanJob, type CloningPlanJob, type PlanOutcome } from './cloningPlanJob'
import { productOfPlan } from './cloningProduct'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan, type MadeBy } from './cloningTypes'
import { oligosOfPlan } from './oligoListActions'
import { primersOfAmplicon } from './ampliconPrimers'
import { planTemplates } from './planTemplates'
import { planInputOf, productNameOf, templateLabel } from './cloningViewModel'
import type { Chemistry, PlanOptions } from './planCloning'
import { applyPrimerNames, primerBases, primerKey, type PrimerNames } from './primerNames'

interface FeatureSpec {
  name: string
  type: string
  start: number
  end: number
  strand?: 1 | -1
  notes?: Record<string, string[]>
  locations?: { start: number; end: number }[]
  arrowheadType?: string
}

interface PartSpec {
  name: string
  /** First base in the source; the part runs forward from there, across the origin of a circular source where it reaches past its end. */
  start: number
  length: number
  /** Taken from this feature: the range is the feature's and the part carries its name (what "Add to assembly" on a feature gives). */
  feature?: string
  reverse?: boolean
  unmarked?: boolean
  /** How the part is made where not by PCR on its source: annealed oligos or overlap extension. */
  madeBy?: MadeBy
}

interface ExistingOligoSpec {
  /** The part of the list (0-based) whose first base ('forward') or last base ('reverse') the oligo anneals at. */
  part: number
  end: 'forward' | 'reverse'
  name: string
  /** Bases in front of the part's own: the oligo is longer than its footprint. */
  tail: string
}

interface StateSpec {
  name: string
  /** `copies`: a stretch of the source written again at another place (`from`, `length`, `to`): a part taken from it has no unique primer on its source, so no PCR makes it. */
  source: { length: number; seed: number; features: FeatureSpec[]; copies?: { from: number; length: number; to: number }[] }
  parts: PartSpec[]
  method: Chemistry
  steps: CloningSteps
  enzymes: string[] | null
  existing?: ExistingOligoSpec[]
  /** The name the list carried (the design it came from), and the setting "Annotate parts" of the list (on where absent): the list-level values of the file. */
  listName?: string
  annotateParts?: boolean
  productName?: string
  /** A choice for the junction after the part of this index: the overhang the plan offered at index `alternative` of its alternatives, the enzyme of the one pot, and for Gibson the side of the overlap that the plan did NOT choose. */
  choose?: { overhangAfterPart?: { part: number; alternative: number }; enzymeAfterPart?: { part: number; enzyme: string }; overlapAfterPart?: { part: number } }
  /** Names given to the first new oligos of the plan, in the order of the plan. */
  nameOligos?: string[]
}

/** The window as a user leaves it, with what is needed to open the same window again and what its downstream gives. */
export interface CloningTestState {
  name: string
  /** What the window would save. */
  document: CloningDocument
  /** The oligo table of the PC the state was made on (the existing oligos the plan found at the ends of the parts are among them). */
  oligos: Oligo[]
  /** The question the planners were asked, as the window asked it. */
  job: CloningPlanJob
  /** The plan as the planners gave it (no names applied). */
  outcome: PlanOutcome
}

const ENZYMES = ['BsaI', 'BsmBI', 'AarI', 'SapI', 'BbsI']
const feature = (name: string, type: string, start: number, end: number, extra: Partial<FeatureSpec> = {}): FeatureSpec => ({ name, type, start, end, ...extra })
const note = (...n: string[]) => ({ note: n })

const SPECS: StateSpec[] = [
  {
    name: 'typeIIS-two-step-existing-oligos',
    source: {
      length: 4200,
      seed: 101,
      features: [feature('promoterA', 'promoter', 120, 330, { notes: note('first promoter', 'lab strain 7') }), feature('geneB', 'CDS', 1250, 1700, { strand: -1, notes: { gene: ['gB'], product: ['protein B'] } }), feature('terminatorC', 'terminator', 2350, 2520)],
    },
    // listed from P2 on, so that the first arcs of the two steps are (P1 + P2) and (P3 + P4): the oligo of P1 stands at the start of the first arc and the oligo of P2 at its end
    parts: [
      { name: 'P2', start: 1200, length: 600 },
      { name: 'P3', start: 2300, length: 800 },
      { name: 'P4', start: 3300, length: 700 },
      { name: 'P1', start: 100, length: 700 },
    ],
    method: 'typeIIS',
    steps: 'two-step',
    enzymes: ['BsaI', 'BsmBI', 'AarI'],
    existing: [
      { part: 3, end: 'forward', name: 'oLeft1', tail: 'TTTAA' },
      { part: 0, end: 'reverse', name: 'oRight1', tail: 'CCAAT' },
    ],
    productName: '',
    listName: 'Two-part plan',
  },
  {
    name: 'typeIIS-carried-short-parts',
    source: { length: 5200, seed: 102, features: [feature('prom', 'promoter', 80, 300), feature('rbs', 'RBS', 760, 790, { notes: note('ribosome binding site') }), feature('gene', 'CDS', 800, 1500, { notes: { product: ['a protein'] } }), feature('term', 'terminator', 1510, 1547)] },
    parts: [
      { name: 'Promoter', start: 50, length: 700 },
      { name: 'RBS', start: 760, length: 31 },
      { name: 'CDS', start: 800, length: 800 },
      { name: 'Terminator', start: 1510, length: 38 },
      { name: 'Backbone', start: 2600, length: 1000 },
    ],
    method: 'typeIIS',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'hybrid',
    source: { length: 4800, seed: 103, features: [feature('geneH', 'gene', 200, 900, { strand: -1, notes: { gene: ['gH'] } }), feature('markerH', 'CDS', 2100, 2800)] },
    parts: [
      { name: 'H1', start: 100, length: 800 },
      { name: 'H2', start: 1400, length: 700 },
      { name: 'H3', start: 2100, length: 800 },
      { name: 'H4', start: 3300, length: 600 },
      { name: 'H5', start: 3950, length: 500 },
    ],
    method: 'hybrid',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'reversed-part',
    source: { length: 4000, seed: 104, features: [feature('arrowed', 'CDS', 150, 520, { strand: 1, notes: { product: ['arrow forward'] }, arrowheadType: 'BOTH' }), feature('minus', 'misc_feature', 2050, 2300, { strand: -1, notes: note('on the minus strand') })] },
    parts: [
      { name: 'R1', start: 100, length: 700 },
      { name: 'R2', start: 2000, length: 600, reverse: true },
      { name: 'R3', start: 3000, length: 800 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'unmarked-part',
    source: { length: 4000, seed: 105, features: [feature('promoter35S', 'promoter', 300, 800, { notes: note('CaMV 35S')}), feature('geneU', 'CDS', 1500, 2100)] },
    parts: [
      { name: 'promoter35S', start: 300, length: 501, feature: 'promoter35S', unmarked: true },
      { name: 'U2', start: 1400, length: 800, unmarked: true },
      { name: 'U3', start: 2800, length: 700 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'joined-feature-exons',
    source: {
      length: 4600,
      seed: 106,
      features: [feature('splitGene', 'CDS', 400, 1900, { locations: [{ start: 400, end: 700 }, { start: 1000, end: 1300 }, { start: 1600, end: 1900 }], notes: { gene: ['sg'], product: ['a protein with two introns'] } })],
    },
    parts: [
      { name: 'J1', start: 350, length: 500 },
      { name: 'J2', start: 900, length: 800 },
      { name: 'J3', start: 3000, length: 700 },
    ],
    method: 'typeIIS',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'source-across-the-origin',
    source: { length: 3600, seed: 107, features: [feature('overOrigin', 'CDS', 3400, 150, { notes: { product: ['crosses the origin'] } }), feature('inside', 'misc_feature', 1000, 1200)] },
    parts: [
      { name: 'O1', start: 3300, length: 700 },
      { name: 'O2', start: 1000, length: 600 },
      { name: 'O3', start: 2000, length: 700 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'gibson-two-step-existing-plain-oligos',
    source: { length: 6000, seed: 111, features: [feature('gA', 'CDS', 300, 900, { notes: note('first gene') }), feature('gB', 'CDS', 2200, 2900)] },
    // the oligos of the tables that ARE the plain primer of an end (no tail): the Gibson planner uses them where an end of a molecule asks for a primer with no overlap (CloningPart.plainForward / plainReverse)
    parts: [
      { name: 'Q1', start: 250, length: 700 },
      { name: 'Q2', start: 1400, length: 800 },
      { name: 'Q3', start: 2500, length: 700 },
      { name: 'Q4', start: 3800, length: 900 },
      { name: 'Q5', start: 5000, length: 600 },
    ],
    method: 'gibson',
    steps: 'two-step',
    enzymes: ENZYMES,
    existing: [
      { part: 0, end: 'forward', name: 'oPlainStart', tail: '' },
      { part: 1, end: 'reverse', name: 'oPlainMiddle', tail: '' },
      { part: 4, end: 'reverse', name: 'oPlainEnd', tail: '' },
    ],
  },
  {
    name: 'named-list-with-annotate-parts-off',
    source: { length: 4400, seed: 109, features: [feature('nA', 'promoter', 200, 500, { notes: note('promoter of the design') }), feature('nB', 'CDS', 1200, 1900, { notes: { product: ['a protein'] } })] },
    // "Annotate parts" is off for the whole list: every part stands without a feature named after it, and the name of the list is the name of the product (none was typed)
    parts: [
      { name: 'N1', start: 150, length: 600, unmarked: true },
      { name: 'N2', start: 1150, length: 800, unmarked: true },
      { name: 'N3', start: 2500, length: 700, unmarked: true },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
    listName: 'Cassette design',
    annotateParts: false,
    productName: '',
  },
  {
    name: 'chosen-overhang-and-names',
    source: { length: 5000, seed: 108, features: [feature('c1', 'promoter', 100, 400), feature('c2', 'CDS', 1300, 2000), feature('c3', 'terminator', 3100, 3300)] },
    parts: [
      { name: 'C1', start: 100, length: 800 },
      { name: 'C2', start: 1300, length: 750 },
      { name: 'C3', start: 2600, length: 700 },
      { name: 'C4', start: 3500, length: 900 },
    ],
    method: 'typeIIS',
    steps: 'one-pot',
    enzymes: ENZYMES,
    choose: { overhangAfterPart: { part: 0, alternative: 1 }, enzymeAfterPart: { part: 1, enzyme: 'BsaI' } },
    productName: 'My design',
    nameOligos: ['oDC9001', 'oDC9002', 'oDC9003'],
  },
  {
    name: 'gibson-overlap-side-chosen',
    source: { length: 5000, seed: 117, features: [feature('g1', 'promoter', 100, 400), feature('g2', 'CDS', 1300, 2000, { strand: -1 }), feature('g3', 'terminator', 3100, 3300)] },
    parts: [
      { name: 'G1', start: 100, length: 800 },
      { name: 'G2', start: 1300, length: 750 },
      { name: 'G3', start: 2600, length: 700 },
      { name: 'G4', start: 3500, length: 900 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
    choose: { overlapAfterPart: { part: 1 } },
    productName: 'Overlap side design',
  },
  // ---- the ways to make a part that no PCR makes (shortParts.ts) ----
  {
    name: 'typeIIS-part-carried-half-on-each-neighbour',
    // a 100 bp part that stands twice in its source: no primer of it is unique there, so no PCR makes it and it rides half on the primer of each neighbour; a feature of the part lies across the middle of it
    source: { length: 5200, seed: 112, features: [feature('crossesTheCut', 'misc_feature', 2030, 2070, { notes: note('a feature across the middle of the part') }), feature('geneP', 'CDS', 300, 900, { notes: { product: ['a protein'] } })], copies: [{ from: 2000, length: 100, to: 3500 }] },
    parts: [
      { name: 'S1', start: 100, length: 800 },
      { name: 'Linker', start: 2000, length: 100 },
      { name: 'S3', start: 2300, length: 800 },
      { name: 'S4', start: 4000, length: 700 },
    ],
    method: 'typeIIS',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'gibson-part-carried-half-on-each-neighbour',
    source: { length: 5200, seed: 113, features: [feature('crossesTheCut', 'misc_feature', 2030, 2070, { notes: note('a feature across the middle of the part') }), feature('geneP', 'CDS', 300, 900, { notes: { product: ['a protein'] } })], copies: [{ from: 2000, length: 100, to: 3500 }] },
    parts: [
      { name: 'S1', start: 100, length: 800 },
      { name: 'Linker', start: 2000, length: 100 },
      { name: 'S3', start: 2300, length: 800 },
      { name: 'S4', start: 4000, length: 700 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'typeIIS-part-made-by-overlap-extension',
    // a 320 bp part made from tiles and amplified with its two outer primers (it has no template of its own); features lie inside it and across its first window
    source: { length: 5000, seed: 114, features: [feature('insideTheTiles', 'misc_feature', 1100, 1200, { notes: note('inside the part made by overlap extension') }), feature('cdsOfThePart', 'CDS', 1050, 1290, { strand: -1, notes: { product: ['a protein'] } })] },
    parts: [
      { name: 'O1', start: 100, length: 700 },
      { name: 'Cassette', start: 1000, length: 320, madeBy: 'overlap' },
      { name: 'O3', start: 1600, length: 800 },
      { name: 'O4', start: 2800, length: 700 },
    ],
    method: 'typeIIS',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'gibson-part-made-by-overlap-extension',
    source: { length: 5000, seed: 115, features: [feature('insideTheTiles', 'misc_feature', 1100, 1200, { notes: note('inside the part made by overlap extension') })] },
    parts: [
      { name: 'G1', start: 100, length: 700 },
      { name: 'Cassette', start: 1000, length: 420, madeBy: 'overlap' },
      { name: 'G3', start: 1600, length: 800 },
      { name: 'G4', start: 2800, length: 700 },
    ],
    method: 'gibson',
    steps: 'auto',
    enzymes: ENZYMES,
  },
  {
    name: 'typeIIS-part-made-from-annealed-oligos',
    // a 90 bp part made from two annealed oligos that present the overhangs of its neighbours (no PCR)
    source: { length: 4800, seed: 116, features: [feature('guideSpacer', 'misc_feature', 1010, 1080, { notes: note('a feature of the duplex') })] },
    parts: [
      { name: 'D1', start: 100, length: 700 },
      { name: 'Duplex', start: 1000, length: 90, madeBy: 'annealed' },
      { name: 'D3', start: 1500, length: 800 },
      { name: 'D4', start: 2800, length: 700 },
    ],
    method: 'typeIIS',
    steps: 'auto',
    enzymes: ENZYMES,
  },
]

const sequenceDataOf = (spec: StateSpec['source'], sequence: string) => ({
  sequence,
  circular: true,
  features: Object.fromEntries(
    spec.features.map((f, i) => [`f${i}`, { id: `f${i}`, name: f.name, type: f.type, start: f.start, end: f.end, strand: f.strand ?? 1, notes: f.notes ?? {}, ...(f.locations ? { locations: f.locations } : {}), ...(f.arrowheadType ? { arrowheadType: f.arrowheadType } : {}) }]),
  ),
  primers: {},
})

function makeParts(spec: StateSpec, sequence: string): AssemblyPart[] {
  const data = sequenceDataOf(spec.source, sequence)
  return spec.parts.map((p, i) => {
    const end = (p.start + p.length - 1) % sequence.length
    const taken = partOfSequenceData(data, 'source', { start: p.start, end, name: p.feature })
    if (!taken) throw new Error(`state ${spec.name}: part ${p.name} holds no base`)
    // as the list makes a part (`partFrom`): an empty list of annotations is none
    const made: AssemblyPart = { id: `p${i + 1}`, ...taken.input, name: p.name, annotations: taken.input.annotations?.length ? taken.input.annotations : undefined }
    const turned = p.reverse ? reversedPart(made) : made
    const marked = p.unmarked ? { ...turned, unmarked: true } : turned
    return p.madeBy ? { ...marked, madeBy: p.madeBy } : marked
  })
}

function existingOligosOf(spec: StateSpec, parts: AssemblyPart[]): Oligo[] {
  return (spec.existing ?? []).map((o) => {
    const own = parts[o.part].sequence
    return { name: o.name, sequence: o.end === 'forward' ? o.tail + own.slice(0, 24) : o.tail + revComp(own.slice(-24)) }
  })
}

/** The question the planners are asked for these parts, as the window asks it (`CloningView`: `planInput` and the options of the method). */
function jobOf(spec: StateSpec, parts: AssemblyPart[], oligos: Oligo[], pins: Record<number, string>, enzymePins: Record<number, string>, overlapOn: Record<number, 'left' | 'right'> = {}): CloningPlanJob {
  const planned = planInputOf(parts, oligos)
  const enzymes = spec.enzymes ?? ENZYMES
  const onePot = spec.method === 'typeIIS' && spec.steps === 'one-pot'
  const options: PlanOptions = {
    chemistry: spec.method,
    typeIIS: { stages: spec.steps, enzymes, candidates: spec.enzymes === null, overhangs: pins, junctionEnzymes: onePot ? enzymePins : undefined },
    gibson: { stages: spec.steps === 'one-pot' ? 'auto' : spec.steps, ...(spec.method === 'gibson' && Object.keys(overlapOn).length ? { overlapOn } : {}) },
    hybrid: { enzymes, overhangs: pins },
  }
  return { parts: planned, options }
}

const must = (outcome: PlanOutcome, what: string): CloningPlan => {
  if (isFailure(outcome)) throw new Error(`state ${what}: no plan: ${outcome.reason} | ${outcome.details.slice(0, 3).join(' | ')}`)
  return outcome
}

function build(spec: StateSpec): CloningTestState {
  let sequence = randomDna(spec.source.length, spec.source.seed, ALL_SITES)
  for (const c of spec.source.copies ?? []) sequence = sequence.slice(0, c.to) + sequence.slice(c.from, c.from + c.length) + sequence.slice(c.to + c.length)
  const parts = makeParts(spec, sequence)
  const oligos = existingOligosOf(spec, parts)
  let pins: Record<number, string> = {}
  let enzymePins: Record<number, string> = {}
  let overlapOn: Record<number, 'left' | 'right'> = {}
  let job = jobOf(spec, parts, oligos, pins, enzymePins)
  let outcome = runCloningPlanJob(job)
  const choose = spec.choose
  if (choose) {
    // the choices are read off the first plan: the overhang a window offers at that junction (`alternatives`), and the enzyme named for another
    const first = must(outcome, spec.name)
    if (choose.overhangAfterPart) {
      const j = first.junctions.find((x) => x.afterPart === choose.overhangAfterPart!.part)
      const alt = j?.alternatives?.[choose.overhangAfterPart.alternative]
      if (!alt) throw new Error(`state ${spec.name}: the junction after part ${choose.overhangAfterPart.part} offers no alternative ${choose.overhangAfterPart.alternative}`)
      pins = { [choose.overhangAfterPart.part]: alt }
    }
    if (choose.enzymeAfterPart) enzymePins = { [choose.enzymeAfterPart.part]: choose.enzymeAfterPart.enzyme }
    if (choose.overlapAfterPart) {
      // the side the first plan did not choose, which the plan itself says it can make (`canBeOn`)
      const j = first.junctions.find((x) => x.afterPart === choose.overlapAfterPart!.part)
      const other = j?.overlapOn === 'left' ? 'right' : 'left'
      if (!j || j.kind !== 'overlap' || !j.overlapOn || !j.canBeOn?.includes(other)) throw new Error(`state ${spec.name}: the junction after part ${choose.overlapAfterPart.part} cannot have its overlap on the other amplicon`)
      overlapOn = { [choose.overlapAfterPart.part]: other }
    }
    job = jobOf(spec, parts, oligos, pins, enzymePins, overlapOn)
    outcome = runCloningPlanJob(job)
  }
  const plan = must(outcome, spec.name)
  // the names the user gave to the new oligos, by their bases
  const oligoNames: PrimerNames = {}
  ;(spec.nameOligos ?? []).forEach((n, i) => {
    const fresh = plan.primers.filter((p) => !p.existing)[i]
    if (fresh) oligoNames[primerKey(fresh.sequence)] = n
  })
  // the choices as the window holds them: by the junction (the ids of the two neighbouring parts)
  const junctionKeyAfter = (index: number) => `${parts[index].id}|${parts[(index + 1) % parts.length].id}`
  const overhangs = choose?.overhangAfterPart ? { [junctionKeyAfter(choose.overhangAfterPart.part)]: pins[choose.overhangAfterPart.part] } : {}
  const junctionEnzymes = choose?.enzymeAfterPart ? { [junctionKeyAfter(choose.enzymeAfterPart.part)]: choose.enzymeAfterPart.enzyme } : {}
  const overlapSides = choose?.overlapAfterPart ? { [junctionKeyAfter(choose.overlapAfterPart.part)]: overlapOn[choose.overlapAfterPart.part] } : {}
  const document: CloningDocument = {
    parts,
    method: spec.method,
    steps: spec.steps,
    enzymes: spec.enzymes,
    overhangs,
    junctionEnzymes,
    overlapSides,
    list: { name: spec.listName ?? '', annotateParts: spec.annotateParts ?? true, productName: spec.productName ?? '' },
    oligoNames,
    plan: savedPlanOf({ plan: outcome, job, meta: parts }, parts),
  }
  return { name: spec.name, document, oligos, job, outcome }
}

let made: CloningTestState[] | null = null

/** The states, made once. */
export function cloningTestStates(): readonly CloningTestState[] {
  return (made ??= SPECS.map(build))
}

/** Everything downstream of a plan that the window shows or hands on, as plain data: what the two buttons write, the oligos as they are called outside the window, what each PCR runs on, the steps and the notes. */
export interface CloningDownstream {
  name: string
  product: string
  map: string
  oligos: { name: string; sequence: string; existing: boolean }[]
  pcrs: { product: string; templateLabel: string; template: { seq: string; circular: boolean } | null; primers: { name: string; sequence: string }[] }[]
  steps: string[]
  junctions: string[]
  warnings: string[]
  verdict: string[]
}

/**
 * What the plan section of the window makes of a plan and what the window knows besides (the parts it was made for as the planners were given them, the product name, the names given to the oligos):
 * "Open product" and "Open assembly map" (PlanResult.tsx) made the same way (the plan renamed with the names given to its oligos, the oligos as they are called outside the window, the parts the plan
 * was made for), the oligos, the molecule and the two primers of each PCR (`checkPcr`), the steps, junctions and notes. A source guard pins the expressions of the two buttons to the window's.
 */
export function downstreamOf(plan: CloningPlan, parts: readonly AssemblyPart[], jobParts: CloningPart[], list: Pick<CloningListBlock, 'name' | 'productName'>, oligoNames: PrimerNames, listNames: ReadonlyMap<string, string> = NO_LIST_NAMES): CloningDownstream {
  const named = applyPrimerNames(plan, oligoNames, listNames)
  const name = productNameOf(list.productName, list.name, parts.length)
  const oligos = oligosOfPlan(named, name)
  const templates = planTemplates(named, jobParts)
  return {
    name,
    product: genbankTextOfRebuilt({ ...productOfPlan(named, name, oligos, [...parts]) }),
    map: genbankTextOfRebuilt({ ...assemblyMapOfPlan(named, `${name} assembly map`, [...parts]) }),
    oligos,
    pcrs: named.amplicons.map((a) => {
      const ends = primersOfAmplicon(named, a)
      const t = templates.get(a.moleculeId)
      return {
        product: a.name,
        templateLabel: templateLabel(named, [...parts], a),
        template: t ? { seq: t.seq, circular: t.circular } : null,
        primers: [ends.forward, ends.reverse].map((p, k) => ({ name: a.primers[k], sequence: p?.sequence ?? '' })),
      }
    }),
    steps: named.stages.flatMap((st) => st.reactions.map((r) => `${r.name}: ${r.text}`)),
    junctions: named.junctions.map((j) => `${j.index} ${j.leftPart}|${j.rightPart} ${j.kind} ${j.sequence} ${j.enzyme ?? ''} ${j.where}`),
    warnings: named.warnings,
    verdict: [String(named.verification.circleEqualsTarget), ...named.verification.problems],
  }
}

/** The two texts of `downstreamOf`. */
export function downstreamTexts(plan: CloningPlan, parts: readonly AssemblyPart[], list: Pick<CloningListBlock, 'name' | 'productName'>, oligoNames: PrimerNames, listNames: ReadonlyMap<string, string> = NO_LIST_NAMES): { product: string; map: string; name: string } {
  const { product, map, name } = downstreamOf(plan, parts, [], list, oligoNames, listNames)
  return { product, map, name }
}

/**
 * What ANOTHER PC may hold that a window opened from the file must not take over (cloningDocument.ts namesOfWindow): an oligo list chosen there that holds the new oligos of the plan under other names than the file
 * gives them, by their bases, and names remembered there for two of them. Plain data, so that a gate can hand it to the process that opens the file.
 */
export function otherPcOf(plan: CloningPlan): { chosenListNames: [string, string][]; rememberedNames: PrimerNames } {
  const fresh = plan.primers.filter((p) => !p.existing)
  return {
    chosenListNames: fresh.map((p, i): [string, string] => [primerBases(p.sequence), `oOtherList${i + 1}`]),
    rememberedNames: Object.fromEntries(fresh.slice(0, 2).map((p, i) => [primerKey(p.sequence), `oOtherPc${i + 1}`])),
  }
}
