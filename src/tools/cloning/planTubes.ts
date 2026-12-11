// The reactions ("tubes") of a plan, whatever their chemistry, and what is done with them: the oligos are numbered in one series,
// the junctions and steps are listed, and EVERY reaction is simulated on the sequence (each PCR on its real template, each digest
// and ligation, each joining by overlaps) and the finished molecule is compared with the intended construct.
//
// A plan is a list of tubes. Stage 1 tubes work on the parts; a stage 2 tube joins what stage 1 made. A Type IIS tube cuts and
// ligates the PCR products of its molecules with one enzyme; a Gibson tube joins them through overlaps they share. A tube that
// joins several molecules into a linear product hands it on under `outputId`; the tube that closes the circle has none.
import { countSites } from '../goldengate/assemble'
import { revComp } from '../../util/dna'
import { circularCopies, sameCircle } from './cloningMath'
import { intendedProduct, pcrProducts } from './pcrSim'
import { digestLinear, duplexPiece, endPairings, joinInOrder, mainPieces, type Piece } from './typeIISSim'
import { describePair } from './overhangPairing'
import { enzymeGeometry, type EnzymeGeometry } from './enzymeGeometry'
import { type TubeDesign } from './typeIISDesign'
import type { Tpl } from './primerDesign'
import type { CloningPlan, DesignedPrimer, EnzymeReport, Junction, MadeBy, MadePart, OverlapRefusal, PartTemplate, StageInfo } from './cloningTypes'
import { indicesOf } from '../../util/dna'

export interface PreparedParts {
  /**
   * `sequence` is the whole molecule (short parts its primers carry included); `lo` and `hi` bound the bases that are on the template
   * (the part itself): carried bases lie before `lo` and from `hi` on. `template.start` is where the part's first template base is.
   * `madeBy`: the part is made from oligos (an overlap-extension part is its own template, a duplex has none).
   */
  parts: { id: string; name: string; sequence: string; lo: number; hi: number; template?: PartTemplate; madeBy?: MadeBy; fixedForward?: string; fixedReverse?: string; fixedForwardName?: string; fixedReverseName?: string; plainForward?: string; plainReverse?: string; plainForwardName?: string; plainReverseName?: string }[]
  spans: CloningPlan['parts']
  target: string
}

export interface GMolecule {
  id: string
  name: string
  start: number
  length: number
}

export interface OverlapChoice {
  carrier: 'left' | 'right'
  length: number
  sequence: string
  /** Global start of the overlap. */
  start: number
  gc: number
  /** What the overlap misses of the lab's G/C and length rules, or shares with a near copy in the pool, in words. */
  notes?: string[]
  /** The amplicons the overlap can be on at this junction (`overlapOnOf` of every carrier that has a valid overlap and that the lab's rules allow): what the switch of the junction offers. */
  canBeOn?: ('left' | 'right')[]
  /** Why the overlap cannot be on each amplicon that is not in `canBeOn` (`Junction.cannotBeOn`). */
  cannotBeOn?: Partial<Record<'left' | 'right', OverlapRefusal>>
  /** The amplicons the overlap can be on only as the best possible one there (`Junction.weakOn`). */
  weakOn?: Partial<Record<'left' | 'right', OverlapRefusal>>
}

/**
 * The amplicon whose primer carries the overlap as its 5' tail. The carrier 'left' (the last bases of the left molecule are the overlap) rides on the forward primer of the RIGHT amplicon, the carrier
 * 'right' (the first bases of the right molecule) on the reverse primer of the LEFT amplicon. The same function turns it back: the two are each other's inverse. The user's switch speaks of the amplicon.
 */
export const overlapOnOf = (carrier: 'left' | 'right'): 'left' | 'right' => (carrier === 'left' ? 'right' : 'left')

export interface GPrimer {
  sequence: string
  tail: string
  annealing: string
  annealingGc: number
  clampGc: number
  tm: number | null
  /** See primerDesign: the 3' end matches another site of the template over this many nt. */
  relaxedTo?: number
  /** See primerDesign: the G/C rules this primer misses (only where a plan was made by accepting a miss). */
  notes?: string[]
  /** An oligo that already exists and is used as it is. */
  existing?: boolean
  existingName?: string
  /** See DesignedPrimer.carried: the bases of the tail's 3' end that are a carried part. */
  carried?: number
}

export interface TypeIISTube {
  kind: 'typeIIS'
  stage: 1 | 2
  label: string
  geo: EnzymeGeometry
  /** One pot: every enzyme in the tube (the tube's `geo` is the first). Left out: `geo` alone. */
  geos?: EnzymeGeometry[]
  closed: boolean
  design: TubeDesign
  outputId: string | null
}

/** The enzymes of a Type IIS tube: one, or several that work in one pot. */
const tubeGeos = (t: TypeIISTube): EnzymeGeometry[] => t.geos ?? [t.geo]
/** Their names for a sentence: "BsaI + SapI". */
const tubeEnzymeLabel = (t: TypeIISTube): string => tubeGeos(t).map((g) => g.name).join(' + ')

export interface GibsonTube {
  kind: 'gibson'
  stage: 1 | 2
  label: string
  closed: boolean
  molecules: GMolecule[]
  templates: (string | Tpl)[]
  junctions: OverlapChoice[]
  primers: { forward: GPrimer; reverse: GPrimer }[]
  outputId: string | null
}

export type PlannedTube = TypeIISTube | GibsonTube

/** What each part is amplified from: its source when one is given, otherwise the part itself (an overlap-extension part is amplified from the part as the tiles assemble it). An annealed duplex is amplified from nothing and has no entry. */
export function partTemplates(prepared: PreparedParts): TemplateMap {
  return new Map(prepared.parts.filter((p) => p.madeBy !== 'annealed').map((p) => [p.id, p.template ? { seq: p.template.sequence, circular: p.template.circular, within: { start: p.template.start, length: p.hi - p.lo } } : { seq: p.sequence.slice(p.lo, p.hi), circular: false }]))
}

const moleculesOf = (t: PlannedTube): GMolecule[] => (t.kind === 'typeIIS' ? t.design.primers.map((p) => p.molecule) : t.molecules)
const primersOf = (t: PlannedTube, i: number): { forward: GPrimer; reverse: GPrimer } => (t.kind === 'typeIIS' ? t.design.primers[i] : t.primers[i])
/** The enzyme whose site the tail of this primer carries: the one that cuts the junction the primer builds (the tube's own where it has no junction). */
function primerGeo(t: TypeIISTube, i: number, dir: 'forward' | 'reverse'): EnzymeGeometry {
  const js = t.design.junctions
  const at = dir === 'forward' ? (t.closed ? (i - 1 + js.length) % js.length : i - 1) : i
  return js[at]?.geo ?? t.geo
}
const primerEnzyme = (t: TypeIISTube, i: number, dir: 'forward' | 'reverse'): string => primerGeo(t, i, dir).name
/** An arc a Gibson tube takes as it came out of an earlier reaction (nothing is amplified for it). */
const isArcProduct = (id: string) => id.startsWith('arc ')

type Amplicon = CloningPlan['amplicons'][number]

/**
 * What a reaction amplifies from: a part (or the source it sits in) or the product of an earlier reaction. `within` is where the part lies on its source (its first base and its length) when
 * the source is larger than the part: a copy of the part elsewhere on the source makes products of its own, and the one for the part is the one inside it (pcrSim.intendedProduct).
 */
type TemplateMap = Map<string, { seq: string; circular: boolean; within?: { start: number; length: number } }>

/** The sizes of the products of one PCR for a message: the first few in the order the simulation found them, then how many more (every pair of copies of a repeat makes one). */
function productSizes(products: { sequence: string }[]): string {
  const sizes = products.map((p) => `${p.sequence.length} bp`)
  return sizes.length > MAX_SIZES_NAMED ? `${sizes.slice(0, MAX_SIZES_NAMED).join(', ')} and ${sizes.length - MAX_SIZES_NAMED} more` : sizes.join(', ')
}
const MAX_SIZES_NAMED = 8

interface Context {
  templates: TemplateMap
  problems: string[]
  amplicons: Amplicon[]
  primerName: (t: PlannedTube, i: number, d: 'forward' | 'reverse') => string
}

type TubeOutput = { sequence: string; circular: boolean; inputs: string[] }

function simulateTypeIIS(tube: TypeIISTube, ctx: Context): TubeOutput | null {
  const mains: { id: string; piece: Piece }[] = []
  const inputs: string[] = []
  const entries = tube.design.primers
  for (const [i, entry] of entries.entries()) {
    const m = entry.molecule
    if (entry.made === 'annealed') {
      // An annealed duplex is no PCR and is cut by no enzyme: it comes from its two oligos with the overhangs they present, and the simulation reads the piece from the OLIGOS (typeIISSim.duplexPiece),
      // so the two oligos are what is judged, not the design that made them. Its overhangs are those of the windows at its two junctions.
      const js = tube.design.junctions
      const leftLen = js[(i - 1 + js.length) % js.length].geo.overhangLen
      const rightLen = js[i % js.length].geo.overhangLen
      const made = duplexPiece(entry.forward.sequence, entry.reverse.sequence, leftLen, rightLen, tubeGeos(tube).map((g) => g.enzyme))
      const fwd = ctx.primerName(tube, i, 'forward')
      const rev = ctx.primerName(tube, i, 'reverse')
      if (typeof made === 'string') {
        ctx.problems.push(`${m.name}: ${made}`)
        continue
      }
      inputs.push(made.molecule)
      ctx.amplicons.push({ name: m.name, length: made.molecule.length, template: m.name, moleculeId: m.id, stage: tube.stage, primers: [fwd, rev], sequence: made.molecule, tube: tube.label, enzyme: tubeEnzymeLabel(tube), made: 'annealed' })
      mains.push({ id: m.id, piece: made.piece })
      continue
    }
    const template = ctx.templates.get(m.id)
    if (template === undefined) {
      ctx.problems.push(`${m.name}: its template is missing (an earlier reaction produced nothing)`)
      continue
    }
    const fwd = ctx.primerName(tube, i, 'forward')
    const rev = ctx.primerName(tube, i, 'reverse')
    const products = pcrProducts(template.seq, template.circular, entry.forward.sequence, entry.reverse.sequence, 12)
    const wanted = intendedProduct(products, template.seq, template.circular, entry.forward.annealing, entry.reverse.annealing, template.within)
    if (products.length !== 1) {
      ctx.problems.push(`${m.name}: ${products.length} PCR products with ${fwd} + ${rev}${products.length ? ` (${productSizes(products)}; the designed one is ${wanted?.sequence.length} bp)` : ''}`)
      if (!wanted) continue
    }
    const amplicon = wanted!.sequence
    inputs.push(amplicon)
    ctx.amplicons.push({ name: m.name, length: amplicon.length, template: m.name, moleculeId: m.id, stage: tube.stage, primers: [fwd, rev], sequence: amplicon, tube: tube.label, enzyme: tubeEnzymeLabel(tube) })
    const digest = digestLinear(amplicon, tubeGeos(tube).map((g) => g.enzyme))
    const expectedCuts = (tube.closed || i > 0 ? 1 : 0) + (tube.closed || i < entries.length - 1 ? 1 : 0)
    const cuts = digest.pieces.length - 1
    if (cuts !== expectedCuts) ctx.problems.push(`${m.name}: ${tubeEnzymeLabel(tube)} ${tubeGeos(tube).length > 1 ? 'cut' : 'cuts'} its amplicon ${cuts} time${cuts === 1 ? '' : 's'}, expected ${expectedCuts}`)
    const main = mainPieces(digest)
    if (main.length !== 1) {
      ctx.problems.push(`${m.name}: ${main.length} pieces without a site after ${tubeEnzymeLabel(tube)} (${tubeGeos(tube).length > 1 ? 'an enzyme cuts' : 'the enzyme cuts'} inside the part)`)
      if (!main.length) continue
    }
    mains.push({ id: m.id, piece: main.reduce((a, b) => (b.top.length > a.top.length ? b : a)) })
  }
  if (mains.length !== entries.length) return null
  const joined = joinInOrder(mains.map((x) => x.piece))
  if (!joined) {
    ctx.problems.push(`${tube.label}: the overhangs of neighbouring pieces do not pair`)
    return null
  }
  if (tube.closed && !joined.circular) ctx.problems.push(`${tube.label}: the pieces do not close into a circle`)
  // pairings of the pieces that make the product which the design did not intend
  const expected = new Set<string>()
  for (let i = 0; i < mains.length; i++) {
    if (!tube.closed && i === mains.length - 1) continue
    expected.add([`${mains[i].id}:right`, `${mains[(i + 1) % mains.length].id}:left`].sort().join('~'))
  }
  // the pieces are told apart by the id of their molecule, and the user is told their names
  const nameOfMolecule = new Map(entries.map((e) => [e.molecule.id, e.molecule.name]))
  for (const pair of endPairings(mains)) {
    const key = [`${pair.a}:${pair.aSide}`, `${pair.b}:${pair.bSide}`].sort().join('~')
    if (expected.has(key) && pair.kind === 'full') continue // the designed partners
    const how = pair.kind === 'full' ? `through ${pair.overhang}` : `${pair.overhang} with ${pair.other}, ${describePair(pair.kind, pair.overhang, pair.other)}`
    ctx.problems.push(`${tube.label}: ${nameOfMolecule.get(pair.a) ?? pair.a} (${pair.aSide} end) can also pair with ${nameOfMolecule.get(pair.b) ?? pair.b} (${pair.bSide} end) ${how}`)
  }
  return { ...joined, inputs }
}

/** The longest suffix of `a` equal to a prefix of `b` (at least `min` long, shorter than both), or 0. */
export function overlapOf(a: string, b: string, min: number): number {
  const max = Math.min(a.length, b.length) - 1
  for (let l = max; l >= min; l--) if (a.endsWith(b.slice(0, l))) return l
  return 0
}

/** The shortest overlap the Gibson join is simulated with (the literature's cliff: 6 bp joins nothing, 15 bp joins well). */
export const MIN_OVERLAP = 15

function simulateGibson(tube: GibsonTube, ctx: Context): TubeOutput | null {
  const frags: string[] = []
  for (const [i, m] of tube.molecules.entries()) {
    const template = ctx.templates.get(m.id)
    if (template === undefined) {
      ctx.problems.push(`${m.name}: its template is missing (an earlier reaction produced nothing)`)
      return null
    }
    if (isArcProduct(m.id)) {
      frags.push(template.seq)
      continue
    }
    const fwd = ctx.primerName(tube, i, 'forward')
    const rev = ctx.primerName(tube, i, 'reverse')
    const prods = pcrProducts(template.seq, template.circular, tube.primers[i].forward.sequence, tube.primers[i].reverse.sequence, 12)
    const wanted = intendedProduct(prods, template.seq, template.circular, tube.primers[i].forward.annealing, tube.primers[i].reverse.annealing, template.within)
    if (prods.length !== 1) {
      ctx.problems.push(`${m.name}: ${prods.length} PCR products with ${fwd} + ${rev}${prods.length ? ` (${productSizes(prods)}; the designed one is ${wanted?.sequence.length} bp)` : ''}`)
      if (!wanted) return null
    }
    frags.push(wanted!.sequence)
    ctx.amplicons.push({ name: m.name, length: wanted!.sequence.length, template: m.name, moleculeId: m.id, stage: tube.stage, primers: [fwd, rev], sequence: wanted!.sequence, tube: tube.label })
  }
  let seq = frags[0]
  // the bases each joint is made of, to see afterwards whether they occur anywhere else in the molecule they make
  const joints: { text: string; between: string }[] = []
  for (let i = 0; i + 1 < frags.length; i++) {
    const ov = overlapOf(frags[i], frags[i + 1], MIN_OVERLAP)
    if (!ov) {
      ctx.problems.push(`${tube.label}: ${tube.molecules[i].name} and ${tube.molecules[i + 1].name} share no overlap of ${MIN_OVERLAP} nt or more`)
      return null
    }
    joints.push({ text: frags[i + 1].slice(0, ov), between: `${tube.molecules[i].name} and ${tube.molecules[i + 1].name}` })
    seq += frags[i + 1].slice(ov)
  }
  if (tube.closed) {
    const ov = overlapOf(frags[frags.length - 1], frags[0], MIN_OVERLAP)
    if (!ov) {
      ctx.problems.push(`${tube.label}: the last fragment and the first share no overlap of ${MIN_OVERLAP} nt or more`)
      return null
    }
    joints.push({ text: frags[0].slice(0, ov), between: `${tube.molecules[tube.molecules.length - 1].name} and ${tube.molecules[0].name}` })
    seq = seq.slice(0, seq.length - ov)
  }
  // a joint whose bases occur elsewhere in the finished molecule can anneal there too (a wrong circle, a lost part)
  for (const j of joints) {
    const rc = revComp(j.text)
    const copies = tube.closed ? circularCopies(seq, j.text) : indicesOf(seq, j.text).length + (rc === j.text ? 0 : indicesOf(seq, rc).length)
    if (copies > 1) ctx.problems.push(`${tube.label}: the overlap between ${j.between} (${j.text.length} nt) occurs ${copies} times in the joined molecule`)
  }
  // overlaps nobody designed: any other pair of fragments, either strand
  const all = frags.flatMap((f, i) => [{ id: i, s: f }, { id: -i - 1, s: revComp(f) }])
  const follows = (x: number, y: number) => y === x + 1 || (tube.closed && x === frags.length - 1 && y === 0)
  for (const a of all) {
    for (const b of all) {
      if (a.id === b.id) continue
      const ov = overlapOf(a.s, b.s, MIN_OVERLAP)
      if (!ov) continue
      const ai = a.id >= 0 ? a.id : -a.id - 1
      const bi = b.id >= 0 ? b.id : -b.id - 1
      // the same overlap seen on the other strand is no second overlap: two reverse strands pair as their forward neighbours do
      const neighbour = (a.id >= 0 && b.id >= 0 && follows(ai, bi)) || (a.id < 0 && b.id < 0 && follows(bi, ai))
      if (!neighbour) ctx.problems.push(`${tube.label}: ${tube.molecules[ai].name}${a.id < 0 ? ' (reverse strand)' : ''} and ${tube.molecules[bi].name}${b.id < 0 ? ' (reverse strand)' : ''} also overlap by ${ov} nt`)
    }
  }
  return { sequence: seq, circular: tube.closed, inputs: frags }
}

/**
 * What one reaction makes from the given templates, without any reporting: the PCR products of its molecules cut and joined (or
 * assembled). Used to design a later reaction on what an earlier one really produces, tails of existing oligos included.
 */
export function reactionProduct(tube: PlannedTube, templates: TemplateMap): string | null {
  const ctx: Context = { templates, problems: [], amplicons: [], primerName: () => '?' }
  const out = tube.kind === 'typeIIS' ? simulateTypeIIS(tube, ctx) : simulateGibson(tube, ctx)
  return out ? out.sequence : null
}

/**
 * The index, in the list the user gave, of the part that ends at construct position `pos` (the junction after it), or undefined. Members are counted one by one (a part carried half on each
 * neighbour is two members: `planCloning.inListNumbering` turns the count into the list's own), and the first piece of such a part does not END a part: the junction at the cut belongs to no
 * junction of the list.
 */
function userIndexEndingAt(prepared: PreparedParts, pos: number): number | undefined {
  const n = prepared.target.length
  let index = 0
  for (const span of prepared.spans) {
    for (const m of span.members ?? [{ id: span.id, name: span.name, start: span.start, length: span.length, carried: false }]) {
      const endsPart = m.whole === undefined || (m.from ?? 0) + m.length >= m.whole
      if (endsPart && (m.start + m.length) % n === pos % n) return index
      index++
    }
  }
  return undefined
}

/**
 * The index of the span (the molecule the planners were given, in the order they were given them) that ends at construct position `pos`, or undefined: what a choice made for "the junction after
 * molecule k" is keyed by (the overlap side, like the overhang, is moved to this numbering by `planCloning.movePins`).
 */
export function spanIndexEndingAt(prepared: PreparedParts, pos: number): number | undefined {
  const n = prepared.target.length
  const i = prepared.spans.findIndex((s) => (s.start + s.length) % n === pos % n)
  return i < 0 ? undefined : i
}

/**
 * The names of the oligos that already exist (the lab's own, kept as they are): a number the planner makes up never repeats one of them. Before, an existing
 * oligo named "Primer 3" and the third new oligo shared a name, so that a Tm gap, a binding length and a rename read the wrong one of the two.
 */
function namesOfExistingOligos(ordered: PlannedTube[]): Set<string> {
  const taken = new Set<string>()
  for (const tube of ordered) {
    for (const [i, m] of moleculesOf(tube).entries()) {
      if (tube.kind === 'gibson' && isArcProduct(m.id)) continue
      for (const dir of ['forward', 'reverse'] as const) {
        const kept = (primersOf(tube, i)[dir] as { existingName?: string }).existingName
        if (kept) taken.add(kept)
      }
    }
  }
  return taken
}

/** The oligo of the molecule `m` (number `i` of the tube) in one direction as the plan lists it: its name, bases, what it is for, the rules it misses. */
function designedPrimerOf(tube: PlannedTube, i: number, dir: 'forward' | 'reverse', m: GMolecule, name: string): DesignedPrimer {
  const d = primersOf(tube, i)[dir]
  // the enzyme whose site the tail really carries (a tail that is a Gibson overlap carries none)
  const siteOf = tube.kind === 'typeIIS' && d.tail ? primerGeo(tube, i, dir) : undefined
  const tailEnzyme = siteOf && d.tail.toUpperCase().includes(siteOf.site) ? siteOf.name : undefined
  // a tail of a Type IIS tube is only an enzyme's tail where it holds the site: the outer primer of an arc that a later Gibson reaction joins carries the neighbouring arc's native bases (cc2-10)
  const how = (d as { existing?: boolean }).existing ? 'existing oligo' : tube.kind === 'typeIIS' ? (d.tail ? (tailEnzyme ? primerEnzyme(tube, i, dir) : 'carries an overlap') : 'plain') : d.tail ? 'carries an overlap' : 'plain'
  const relaxedTo = (d as { relaxedTo?: number }).relaxedTo
  const notes = (d as { notes?: string[] }).notes ?? []
  // an oligo of an annealed duplex is no primer: it presents an overhang and pairs with its partner (typeIISDesign.designTube)
  const duplex = tube.kind === 'typeIIS' && tube.design.primers[i].made === 'annealed'
  const presents = (d as { presents?: number }).presents
  return {
    name,
    sequence: d.sequence,
    direction: dir,
    tail: d.tail,
    annealing: d.annealing,
    template: m.name,
    stage: tube.stage,
    purpose: duplex ? `${m.name}, annealed oligo, ${dir === 'forward' ? 'top' : 'bottom'} strand` : `${m.name}, ${dir === 'forward' ? 'left' : 'right'} end (${how})`,
    ...(duplex ? { madeFor: 'annealed' as const } : {}),
    ...(presents ? { presents } : {}),
    ...(tailEnzyme ? { enzyme: tailEnzyme } : {}),
    ...((d as { carried?: number }).carried ? { carried: (d as { carried?: number }).carried } : {}),
    annealingGc: d.annealingGc,
    clampGc: d.clampGc,
    tm: d.tm,
    existing: (d as { existing?: boolean }).existing || undefined,
    warning: [relaxedTo ? `its 3′ end also matches another site of the template (shared stretch up to ${relaxedTo} nt)` : '', ...notes].filter(Boolean).join('; ') || undefined,
  }
}

/** The junctions a tube makes, numbered from `firstIndex` in the plan: the overhangs of a Type IIS tube, the overlaps of a Gibson tube (the notes of an overlap go to `warnings`). */
function junctionsOfTube(prepared: PreparedParts, tube: PlannedTube, firstIndex: number, warnings: string[]): Junction[] {
  const out: Junction[] = []
  if (tube.kind === 'typeIIS') {
    for (const j of tube.design.junctions) {
      const left = tube.design.primers[j.after].molecule
      const right = tube.design.primers[(j.after + 1) % tube.design.primers.length].molecule
      out.push({ index: firstIndex + out.length, leftPart: left.name, rightPart: right.name, kind: 'overhang', sequence: j.window.seq, enzyme: j.geo.name, stage: tube.stage, start: j.window.start, gc: j.window.gc, where: j.window.where, afterPart: userIndexEndingAt(prepared, left.start + left.length), alternatives: j.alternatives })
    }
  } else {
    for (const [i, j] of tube.junctions.entries()) {
      const left = tube.molecules[i]
      const right = tube.molecules[(i + 1) % tube.molecules.length]
      const where = j.carrier === 'left' ? `last ${j.length} bases of ${left.name}, carried by the forward primer of ${right.name}` : `first ${j.length} bases of ${right.name}, carried by the reverse primer of ${left.name}`
      for (const note of j.notes ?? []) warnings.push(`Junction ${left.name} | ${right.name}: ${note}`)
      out.push({ index: firstIndex + out.length, leftPart: left.name, rightPart: right.name, kind: 'overlap', sequence: j.sequence, stage: tube.stage, start: j.start, gc: j.gc, where, afterPart: userIndexEndingAt(prepared, left.start + left.length), overlapOn: overlapOnOf(j.carrier), ...(j.canBeOn ? { canBeOn: j.canBeOn } : {}), ...(j.cannotBeOn ? { cannotBeOn: j.cannotBeOn } : {}), ...(j.weakOn ? { weakOn: j.weakOn } : {}) })
    }
  }
  return out
}

/**
 * The oligos of the tubes, in one series of numbers, the steps and the junctions, in the order of the stages. `names` holds the name each oligo of each reaction got ("Tube A:0:forward"),
 * for the messages of the simulation; `warnings` takes the notes of the junctions.
 */
function describeTubes(prepared: PreparedParts, ordered: PlannedTube[], warnings: string[]): { primers: DesignedPrimer[]; names: Map<string, string>; junctions: Junction[]; stages: StageInfo[]; made: MadePart[] } {
  const primers: DesignedPrimer[] = []
  const names = new Map<string, string>()
  const junctions: Junction[] = []
  const stages: StageInfo[] = []
  const made: MadePart[] = []
  let counter = 0
  const takenNames = namesOfExistingOligos(ordered)
  for (const tube of ordered) {
    let info = stages.find((s) => s.stage === tube.stage)
    if (!info) {
      info = { stage: tube.stage, reactions: [] }
      stages.push(info)
    }
    const mols = moleculesOf(tube)
    const lines: string[] = []
    for (const [i, m] of mols.entries()) {
      if (tube.kind === 'gibson' && isArcProduct(m.id)) continue
      const first = primers.length
      for (const dir of ['forward', 'reverse'] as const) {
        let name = (primersOf(tube, i)[dir] as { existingName?: string }).existingName
        while (!name) {
          const numbered = `Primer ${++counter}`
          if (!takenNames.has(numbered)) name = numbered
        }
        names.set(`${tube.label}:${i}:${dir}`, name)
        primers.push(designedPrimerOf(tube, i, dir, m, name))
      }
      const pair = `${names.get(`${tube.label}:${i}:forward`)} + ${names.get(`${tube.label}:${i}:reverse`)}`
      if (tube.kind === 'typeIIS' && tube.design.primers[i].made === 'annealed') {
        // an annealed duplex: two oligos that anneal (no PCR); its own line of the steps, before the reaction that digests and ligates it
        made.push({ id: m.id, name: m.name, mode: 'annealed', oligos: [first, first + 1] })
        info.reactions.push({ name: `${m.name}: annealed oligos`, text: `anneal ${pair} (no PCR)` })
      } else lines.push(`${m.name}: ${pair}`)
    }
    if (lines.length) info.reactions.push({ name: `${tube.label}: PCR`, text: lines.join('; ') })
    const joinedNames = mols.map((m) => m.name).join(' + ')
    info.reactions.push({
      name: `${tube.label}: ${tube.kind === 'typeIIS' ? tubeEnzymeLabel(tube) : 'Gibson'}`,
      text: tube.kind === 'typeIIS' ? `digest and ligate ${joinedNames}${tube.closed ? ' into the circle' : ' (one linear product)'}` : `assemble ${joinedNames}${tube.closed ? ' into the circle' : ' (one linear product)'}`,
    })
    junctions.push(...junctionsOfTube(prepared, tube, junctions.length, warnings))
  }
  return { primers, names, junctions, stages, made }
}

/** Every reaction of the plan simulated on the sequence, in the order of the stages: what each one makes (a linear product a later reaction works on, or the finished circle) and what the simulation found. */
function simulateTubes(prepared: PreparedParts, ordered: PlannedTube[], names: Map<string, string>): { ctx: Context; products: CloningPlan['products']; circle: string | null } {
  const ctx: Context = {
    templates: partTemplates(prepared),
    problems: [],
    amplicons: [],
    primerName: (t, i, d) => names.get(`${t.label}:${i}:${d}`) ?? '?',
  }
  let circle: string | null = null
  const products: CloningPlan['products'] = []
  for (const tube of ordered) {
    const out = tube.kind === 'typeIIS' ? simulateTypeIIS(tube, ctx) : simulateGibson(tube, ctx)
    if (!out) continue
    products.push({ tube: tube.label, kind: tube.kind, enzyme: tube.kind === 'typeIIS' ? tubeEnzymeLabel(tube) : undefined, closed: tube.closed, sequence: out.sequence, inputs: out.inputs, outputId: tube.outputId ?? undefined })
    if (tube.outputId) ctx.templates.set(tube.outputId, { seq: out.sequence, circular: false })
    else circle = out.sequence
  }
  return { ctx, products, circle }
}

/** How many sites of each Type IIS enzyme of the plan the finished circle holds (none are counted where no circle came out). */
function sitesInProductOf(circle: string | null, tubes: PlannedTube[]): Record<string, number> {
  const enzymeNames = [...new Set(tubes.flatMap((t) => (t.kind === 'typeIIS' ? tubeGeos(t).map((g) => g.name) : [])))]
  const sitesInProduct: Record<string, number> = {}
  if (circle) {
    for (const name of enzymeNames) {
      const e = enzymeGeometry(name)?.enzyme
      if (e) sitesInProduct[name] = countSites(circle, true, e)
    }
  }
  return sitesInProduct
}

export function buildPlanFromTubes(prepared: PreparedParts, tubes: PlannedTube[], reports: EnzymeReport[], warnings: string[]): CloningPlan {
  const ordered = [...tubes].sort((a, b) => a.stage - b.stage)
  const { primers, names, junctions, stages, made } = describeTubes(prepared, ordered, warnings)
  const { ctx, products, circle } = simulateTubes(prepared, ordered, names)
  const sitesInProduct = sitesInProductOf(circle, tubes)
  const equals = !!circle && sameCircle(circle, prepared.target)
  if (circle && !equals) ctx.problems.push(`the simulated product (${circle.length} bp) is not the intended construct (${prepared.target.length} bp)`)
  if (!circle && !ctx.problems.length) ctx.problems.push('no finished molecule came out of the simulation')
  for (const p of primers) if (p.sequence.length > 100) warnings.push(`${p.name} is ${p.sequence.length} nt (over 100)`)
  for (const p of primers) if (p.warning) warnings.push(`${p.name}: ${p.warning}`)
  const kinds = new Set(tubes.map((t) => t.kind))
  return {
    chemistry: kinds.size > 1 ? 'hybrid' : kinds.has('gibson') ? 'gibson' : 'typeIIS',
    target: prepared.target,
    parts: prepared.spans,
    enzymes: reports,
    stages: stages.sort((a, b) => a.stage - b.stage),
    primers,
    junctions,
    products,
    amplicons: ctx.amplicons,
    warnings,
    verification: { circleEqualsTarget: equals, productLength: circle ? (circle as string).length : null, problems: ctx.problems, sitesInProduct },
    ...(made.length ? { made } : {}),
  }
}
