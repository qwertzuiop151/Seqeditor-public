// A Type IIS cloning plan for an ordered set of parts that close into a circle.
//
//   single step: one enzyme with NO site in the construct joins every part in one reaction (every part is amplified with
//                a primer pair whose tails carry the site and the overhang);
//   two steps:   the circle is cut into arcs of neighbouring parts. Each arc with several parts is joined in its own tube
//                (an enzyme with no site in that arc; the outer primers are plain, or existing oligos), the joined arcs are
//                amplified with tailed primers and joined in a second reaction by an enzyme with no site in the construct.
//                This is how the lab built pDC143 (two tubes with two enzymes, then a third);
//   one pot:     SEVERAL enzymes work in ONE tube. Every chosen enzyme must be free of sites in the finished construct; each junction is
//                cut by one of them (searched, or chosen per junction), and the overhangs of the whole tube must not pair with one
//                another, those of different lengths included (a 3-nt end with 3 of the 4 nt of a 4-nt end).
//
// Whatever is designed is then SIMULATED (planTubes.ts): every PCR on its real template, every digest and ligation on the
// sequence, and the finished molecule is compared with the intended construct. A design that does not reproduce the
// construct is reported with the reason; it is never returned as a plan. The second step is designed on what the first step
// really makes (the simulated product, tails of existing oligos included), not on the arc as it is drawn.
import { countSites } from '../goldengate/assemble'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { isLabStock, labStockNumber } from '../../enzymes/labStockCatalog'
import { displayEnzymeName } from '../../enzymes/enzymeDisplayName'
import { cleanBases, isPureAcgt } from '../../util/dna'
import { designTube, enzymeGeometry, type CandidateSet, type EnzymeGeometry, type Molecule } from './typeIISDesign'
import { buildPlanFromTubes, partTemplates, reactionProduct, type PlannedTube, type PreparedParts, type TypeIISTube } from './planTubes'
import { betterPlan, isClean } from './planPreference'
import { plainTpl, tplSlice, type Tpl } from './primerDesign'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan, type CloningRules, type EnzymeReport, type PartSpan, type PlanFailure } from './cloningTypes'

export const DEFAULT_ENZYMES = ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI']

export interface TypeIISOptions {
  rules?: Partial<CloningRules>
  /** Candidate enzymes; the planners try them in the order of `rankEnzymes`. */
  enzymes?: string[]
  /**
   * `enzymes` is a POOL of candidates, not the tube: a one-pot plan then picks the smallest tube of them that works (two enzymes first), leaving out the
   * ones that cut the finished construct and saying so. Without it (a list the user chose) every enzyme in the list goes into the tube.
   */
  candidates?: boolean
  /** 'auto' tries one reaction first and arcs next; 'single' and 'two-step' force one of them; 'one-pot' puts all chosen enzymes in one tube. */
  stages?: 'auto' | 'single' | 'two-step' | 'one-pot'
  /** One pot: the enzyme chosen for a junction (key = the junction after part i, value = the name of one of the chosen enzymes). */
  junctionEnzymes?: Record<number, string>
  /** Two-step: the arcs as lists of part indices, in circle order (neighbours, covering all parts). Default: searched. */
  groups?: number[][]
  /** The overhang chosen for a junction: key = the junction after part i (0-based; the last closes the circle), value = the bases. */
  overhangs?: Record<number, string>
  /** Stop searching groupings after this many milliseconds and say so (default 30 s). */
  timeBudgetMs?: number
}

export type { PreparedParts }

export function prepareParts(input: CloningPart[]): PreparedParts | PlanFailure {
  if (input.length < 2) return { failed: true, reason: 'at least two parts are needed', details: [] }
  const parts: PreparedParts['parts'] = []
  const spans: PartSpan[] = []
  let at = 0
  for (const [i, p] of input.entries()) {
    const seq = cleanBases(p.sequence)
    if (!seq) return { failed: true, reason: `${p.name} has no bases`, details: [] }
    if (!isPureAcgt(seq)) return { failed: true, reason: `${p.name} contains bases other than A, C, G and T`, details: [] }
    // short parts the primers of this part carry, before and behind it
    const carriedLeft = (p.carriedLeft ?? []).map((c) => ({ ...c, sequence: cleanBases(c.sequence) }))
    const carriedRight = (p.carriedRight ?? []).map((c) => ({ ...c, sequence: cleanBases(c.sequence) }))
    const bad = [...carriedLeft, ...carriedRight].find((c) => !c.sequence || !isPureAcgt(c.sequence))
    if (bad) return { failed: true, reason: `${bad.name} has no bases or contains bases other than A, C, G and T`, details: [] }
    const left = carriedLeft.map((c) => c.sequence).join('')
    const right = carriedRight.map((c) => c.sequence).join('')
    let template: PreparedParts['parts'][number]['template']
    if (p.template) {
      // A base other than A, C, G and T somewhere in the template (an N, an IUPAC code) is no reason to refuse it: every primer is matched with exact
      // bases, so such a base matches none and the rest of the template is still read in full. Only the part itself must be unambiguous (checked above).
      const ts = cleanBases(p.template.sequence)
      const t: Tpl = { seq: ts, circular: p.template.circular, offset: p.template.start, length: seq.length }
      if (tplSlice(t, 0, seq.length) !== seq) return { failed: true, reason: `the template of ${p.name} does not carry the part at the given position`, details: [] }
      template = { sequence: ts, circular: p.template.circular, start: p.template.start }
    }
    // an existing oligo is used as it is, so it cannot carry bases it was not made with: a side that carries short parts gets a new primer
    const fixedForward = p.fixedForward && !left ? cleanBases(p.fixedForward) : undefined
    const fixedReverse = p.fixedReverse && !right ? cleanBases(p.fixedReverse) : undefined
    if ((fixedForward && !isPureAcgt(fixedForward)) || (fixedReverse && !isPureAcgt(fixedReverse))) return { failed: true, reason: `an oligo given for ${p.name} contains bases other than A, C, G and T`, details: [] }
    const full = left + seq + right
    const name = carriedLeft.length || carriedRight.length ? [...carriedLeft, { name: p.name }, ...carriedRight].map((c) => c.name).join(' + ') : p.name
    const members: NonNullable<PartSpan['members']> = []
    let cursor = at
    for (const c of carriedLeft) {
      members.push({ id: c.id, name: c.name, start: cursor, length: c.sequence.length, carried: true })
      cursor += c.sequence.length
    }
    members.push({ id: p.id, name: p.name, start: cursor, length: seq.length, carried: false })
    cursor += seq.length
    for (const c of carriedRight) {
      members.push({ id: c.id, name: c.name, start: cursor, length: c.sequence.length, carried: true })
      cursor += c.sequence.length
    }
    parts.push({ id: p.id, name, sequence: full, lo: left.length, hi: left.length + seq.length, template, fixedForward, fixedReverse, fixedForwardName: p.fixedForwardName, fixedReverseName: p.fixedReverseName })
    spans.push({ index: i, id: p.id, name, start: at, length: full.length, members })
    at += full.length
  }
  const ids = parts.map((p) => p.id)
  if (new Set(ids).size !== ids.length) return { failed: true, reason: 'two parts have the same id', details: [] }
  return { parts, spans, target: parts.map((p) => p.sequence).join('') }
}

/** What a part is amplified from, as a template the primer design reads: its source when given, else the part itself. */
export function partTpl(prepared: PreparedParts, i: number): Tpl {
  const p = prepared.parts[i]
  // the molecule is the part plus the short parts its primers carry; only the bases from `lo` to `hi` are on the template
  if (p.lo === 0 && p.hi === p.sequence.length) return p.template ? { seq: p.template.sequence, circular: p.template.circular, offset: p.template.start, length: p.sequence.length } : plainTpl(p.sequence)
  return p.template
    ? { seq: p.template.sequence, circular: p.template.circular, offset: p.template.start - p.lo, length: p.sequence.length, lo: p.lo, hi: p.hi }
    : { seq: p.sequence.slice(p.lo, p.hi), circular: false, offset: -p.lo, length: p.sequence.length, lo: p.lo, hi: p.hi }
}

/** The bases a molecule's primers carry in front of and behind its template part ('' where it carries none, and for an arc made by an earlier reaction). */
export function carryOf(prepared: PreparedParts, id: string): { left: string; right: string } {
  const p = prepared.parts.find((x) => x.id === id)
  return p ? { left: p.sequence.slice(0, p.lo), right: p.sequence.slice(p.hi) } : { left: '', right: '' }
}

export interface EnzymeAnalysis {
  geo: EnzymeGeometry
  report: EnzymeReport
}

/**
 * Why a typed enzyme name cannot be used: not in the library at all, or in it but with a site or a cut geometry the planners do
 * not handle (a degenerate site, a cut upstream of the site). A name typed twice is reported once.
 */
export function unusableEnzymes(names: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const key = name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (enzymeGeometry(name)) continue
    out.push(getKnownEnzyme(name) ? `${name} is in the library but is not a Type IIS enzyme that cuts downstream of an unambiguous site` : `${name} is not in the enzyme library`)
  }
  return out
}

/**
 * The candidate enzymes in the order the planners try them (issue #191, 03.11.2026: every Type IIS enzyme is a candidate and the
 * best is chosen). Enzymes that cut alike (same site, same cut positions: BsaI and Eco31I, SapI and LguI) are ONE candidate, so a plan
 * is not designed twice and a failure is not reported twice. Order: an enzyme the lab stocks as a kit tube first (whichever name of the
 * tube was given: SapI counts as the LguI tube, and a group is named by the spelling the sheet uses), then the longer overhang (4 nt
 * before 3 nt), then the order given. The old default list keeps its order under this rule (BsaI BsmBI BbsI SapI AarI). Fewest reactions comes first in the planners themselves:
 * every candidate is tried in one reaction before any two-step plan. Names the planners cannot use are left out (reported by
 * `unusableEnzymes`).
 */
/** Two enzymes cut alike when site and both snip offsets agree (BsaI and Eco31I, SapI and LguI). */
export const cutKey = (e: { site: string; topSnipOffset: number; bottomSnipOffset: number }): string => `${e.site.toUpperCase()}|${e.topSnipOffset}|${e.bottomSnipOffset}`

/** The lab stocks this enzyme as a kit tube, under this spelling or under another name of the same tube (SapI is the LguI tube, 581). */
const onKitSheet = (name: string): boolean => (labStockNumber(name) ?? labStockNumber(displayEnzymeName(name))) !== undefined

/** Enzymes that cut alike (isoschizomers: same recognition sequence, same cut) are ONE enzyme here. `name` is the one shown, `names` all that were given. */
export interface EnzymeGroup {
  name: string
  names: string[]
  site: string
  overhangLen: number
}

/**
 * The enzymes in the order the planners try them, one entry per cut (issue #191; 03.11.2026: it makes no sense to treat
 * isoschizomers differently when they recognise the same sequence). The group is shown under the spelling the kit sheet
 * uses, else under the first name given; the other names stay on the group so a search for any of them finds it.
 */
export function enzymeGroups(names: string[]): EnzymeGroup[] {
  const best = new Map<string, { name: string; names: string[]; at: number; spelled: boolean; stock: boolean; overhang: number; site: string }>()
  names.forEach((name, at) => {
    const geo = enzymeGeometry(name)
    if (!geo) return
    const cut = cutKey(geo.enzyme)
    const entry = { name, names: [name], at, spelled: isLabStock(name), stock: onKitSheet(name), overhang: geo.overhangLen, site: geo.enzyme.site.toUpperCase() }
    const held = best.get(cut)
    if (!held) best.set(cut, entry)
    else if (entry.spelled && !held.spelled) best.set(cut, { ...entry, names: [...held.names, name], at: held.at })
    else held.names.push(name) // the name the kit sheet spells replaces another name of the same cut; the group keeps its earliest place in the list
  })
  return [...best.values()]
    .sort((a, b) => Number(b.stock) - Number(a.stock) || b.overhang - a.overhang || a.at - b.at)
    .map((e) => ({ name: e.name, names: e.names, site: e.site, overhangLen: e.overhang }))
}

export function rankEnzymes(names: string[]): string[] {
  return enzymeGroups(names).map((g) => g.name)
}

/** The shortest overhang an enzyme may leave to be a default candidate: two nucleotides do not hold a ligation (`overhangPairing.pairKind`). */
export const MIN_DEFAULT_OVERHANG = 3

/**
 * The candidates a new installation starts with (issue #191, and 03.11.2026 on EcoPI: removed): `rankEnzymes` of the enzymes whose
 * overhang is long enough to hold. EcoPI (a type III enzyme the library carries with a 2 nt overhang) stays selectable by hand and is
 * ranked like any other enzyme then; it is only left out of the automatic choice.
 */
export const defaultCandidates = (names: string[]): string[] => rankEnzymes(names.filter((n) => (enzymeGeometry(n)?.overhangLen ?? 0) >= MIN_DEFAULT_OVERHANG))

export function analyseEnzymes(names: string[], prepared: PreparedParts): EnzymeAnalysis[] {
  const out: EnzymeAnalysis[] = []
  const seen = new Set<string>()
  for (const name of rankEnzymes(names)) {
    const key = name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    const geo = enzymeGeometry(name)
    if (!geo) continue
    const sitesPerPart = prepared.parts.map((p) => countSites(p.sequence, false, geo.enzyme))
    const inConstruct = countSites(prepared.target, true, geo.enzyme)
    out.push({ geo, report: { enzyme: name, sitesPerPart, sitesInConstruct: inConstruct, cleanEverywhere: inConstruct === 0 } })
  }
  return out
}

/** The molecule an arc of parts is: one part itself, or the parts joined in an earlier reaction. */
export function arcMolecule(spans: PartSpan[], idx: number[], arcNo: number): Molecule {
  return {
    id: idx.length === 1 ? spans[idx[0]].id : `arc ${arcNo}`,
    name: idx.length === 1 ? spans[idx[0]].name : idx.map((i) => spans[i].name).join(' + '),
    start: spans[idx[0]].start,
    length: idx.reduce((s, i) => s + spans[i].length, 0),
  }
}

/** How many ways there are to cut the circle of n parts into 2 or more arcs: 2^n - n - 1 (a number, however large). */
export const groupingCount = (n: number): number => 2 ** n - n - 1

/** The ways to choose `a` of the `n` junctions, in the order of the number that has exactly those bits set (the last, highest junction changes slowest). */
function* choicesOfJunctions(n: number, a: number): Generator<number[]> {
  const c = Array.from({ length: a }, (_, i) => i)
  for (;;) {
    yield c.slice()
    let i = 0
    while (i < a && c[i] + 1 === (i + 1 < a ? c[i + 1] : n)) i++
    if (i === a) return
    c[i]++
    for (let j = 0; j < i; j++) c[j] = j
  }
}

/**
 * Every way to cut the circle of n parts into >= 2 arcs, fewest arcs first, then the shortest longest arc, then by the number of the junction set, ONE AT A TIME
 * (cc2-03: all 2^n of them as arrays were 2 GB for 20 parts and more than the heap of the window for 22, before anything was planned and before the time budget
 * could be looked at). Arcs are lists of part indices, the arc holding part 0 leads. Junction i lies after part i.
 */
export function* groupingsInOrder(n: number): Generator<number[][]> {
  const arcsOf = (bounds: number[]): number[][] => {
    const arcs: number[][] = []
    for (let b = 0; b < bounds.length; b++) {
      const from = (bounds[b] + 1) % n
      const to = bounds[(b + 1) % bounds.length]
      const arc: number[] = []
      for (let i = from; ; i = (i + 1) % n) {
        arc.push(i)
        if (i === to) break
      }
      arcs.push(arc)
    }
    // rotate so that the arc holding part 0 leads (a stable order)
    const lead = arcs.findIndex((a) => a.includes(0))
    return [...arcs.slice(lead), ...arcs.slice(0, lead)]
  }
  const longestArc = (bounds: number[]): number => {
    let longest = bounds[0] + n - bounds[bounds.length - 1]
    for (let b = 1; b < bounds.length; b++) longest = Math.max(longest, bounds[b] - bounds[b - 1])
    return longest
  }
  for (let a = 2; a <= n; a++) {
    // with `a` arcs the longest one has at least ceil(n / a) parts and at most n - a + 1
    for (let longest = Math.ceil(n / a); longest <= n - a + 1; longest++) {
      for (const bounds of choicesOfJunctions(n, a)) if (longestArc(bounds) === longest) yield arcsOf(bounds)
    }
  }
}

/** All ways to cut the circle of n parts into >= 2 arcs as an array (for small n: tests and scripts; the planners take them one at a time). */
export function groupings(n: number): number[][][] {
  return Array.from(groupingsInOrder(n))
}

export const TUBE_LABELS = 'ABCDEFGH'

/** The reaction that joins the parts of one arc (a chain with plain, existing or tailed outer primers), with the first enzyme that works. */
export function designChainTube(
  prepared: PreparedParts,
  arc: number[],
  arcNo: number,
  analyses: EnzymeAnalysis[],
  rules: CloningRules,
  label: string,
  outer: { left: string; right: string },
  reasons: string[],
  overhangs?: Record<number, string>,
  /**
   * The candidate windows of the junctions inside arcs, kept for the whole search: the same two parts make the same junction in every grouping that
   * has them side by side in an arc (the molecules are the parts, the templates their templates), and working the windows out (every window, every
   * primer, every G/C rule) was 80 % of the time of a search over the groupings of ten parts (13 s of 16 for ten AT-rich parts, measured 24.11.2026).
   */
  candidateCache?: Map<string, CandidateSet>,
): TypeIISTube | null {
  const { spans, target } = prepared
  const mol = arcMolecule(spans, arc, arcNo)
  const seq = arc.map((i) => prepared.parts[i].sequence).join('')
  const molecules: Molecule[] = arc.map((i) => ({ id: spans[i].id, name: spans[i].name, start: spans[i].start, length: spans[i].length }))
  const templates = arc.map((i) => partTpl(prepared, i))
  const outerPer = arc.map((_, k) => ({ left: k === 0 ? outer.left : '', right: k === arc.length - 1 ? outer.right : '' }))
  // existing oligos at the chain's two ends
  const fixedOuter = arc.map((i, k) => ({
    left: k === 0 ? prepared.parts[i].fixedForward : undefined,
    right: k === arc.length - 1 ? prepared.parts[i].fixedReverse : undefined,
    leftName: k === 0 ? prepared.parts[i].fixedForwardName : undefined,
    rightName: k === arc.length - 1 ? prepared.parts[i].fixedReverseName : undefined,
  }))
  const pins = arc.map((i) => overhangs?.[i])
  for (const a of analyses) {
    if (countSites(seq, false, a.geo.enzyme) !== 0) continue
    const res = designTube({ target, molecules, templates, closed: false, geo: a.geo, rules, outer: outerPer, fixedOuter, pins, cache: candidateCache, junctionId: (i) => `after part ${arc[i]}` })
    if (res.ok) return { kind: 'typeIIS', stage: 1, label, geo: a.geo, closed: false, design: res.design, outputId: mol.id }
    reasons.push(`${mol.name} with ${a.geo.name}: ${res.reason}`)
  }
  reasons.push(`no enzyme can join ${mol.name} (every candidate cuts inside it or fails the design)`)
  return null
}

/** Design the reactions of one grouping (Type IIS all the way), or say why not. */
function designGrouping(prepared: PreparedParts, arcs: number[][], analyses: EnzymeAnalysis[], rules: CloningRules, reasons: string[], overhangs?: Record<number, string>, candidateCache?: Map<string, CandidateSet>): PlannedTube[] | null {
  const { spans, target } = prepared
  const tubes: PlannedTube[] = []
  const finalMolecules: Molecule[] = []
  const finalTemplates: Tpl[] = []
  const templates = partTemplates(prepared)
  let tubeNo = 0
  for (const [ai, arc] of arcs.entries()) {
    finalMolecules.push(arcMolecule(spans, arc, ai + 1))
    if (arc.length === 1) {
      finalTemplates.push(partTpl(prepared, arc[0]))
      continue
    }
    const tube = designChainTube(prepared, arc, ai + 1, analyses, rules, `Tube ${TUBE_LABELS[tubeNo]}`, { left: '', right: '' }, reasons, overhangs, candidateCache)
    if (!tube) return null
    tubes.push(tube)
    tubeNo++
    // the next reaction works on what this one really makes (tails of existing oligos at its ends included)
    const product = reactionProduct(tube, templates)
    const arcSeq = arc.map((i) => prepared.parts[i].sequence).join('')
    const lead = product ? product.indexOf(arcSeq) : -1
    if (!product || lead < 0) {
      reasons.push(`the reaction that joins ${tube.design.primers.map((p) => p.molecule.name).join(' + ')} does not make a product that carries them`)
      return null
    }
    templates.set(tube.outputId ?? '', { seq: product, circular: false })
    finalTemplates.push({ seq: product, circular: false, offset: lead, length: arcSeq.length })
  }
  const pins = arcs.map((arc) => overhangs?.[arc[arc.length - 1]])
  for (const a of analyses) {
    if (!a.report.cleanEverywhere) continue
    const res = designTube({ target, molecules: finalMolecules, templates: finalTemplates, closed: true, geo: a.geo, rules, pins })
    if (res.ok) {
      tubes.push({ kind: 'typeIIS', stage: 2, label: `Tube ${TUBE_LABELS[tubeNo]}`, geo: a.geo, closed: true, design: res.design, outputId: null })
      return tubes
    }
    reasons.push(`final reaction with ${a.geo.name}: ${res.reason}`)
  }
  reasons.push('no enzyme without a site in the construct can close the circle')
  return null
}

/**
 * Every way to give the junctions of a ring one of `k` enzymes (a pinned junction keeps its enzyme), the ones most likely to be wanted
 * first: all enzymes used, then the most parts flanked by one enzyme (a part that enters one slot), then the most even use of the
 * enzymes, then the order of preference. At most `limit` assignments are made.
 */
export function enzymeAssignments(junctions: number, k: number, pinned: readonly (number | undefined)[], limit = 20000): number[][] {
  // RANKED BEFORE IT IS CUT (cc1b-03): the ways were listed depth first and the list stopped at the first `limit`, so from ten junctions with three enzymes
  // the first junctions never got the later enzymes, and the ranking below was applied to a list that had lost most of what ranks well. The ranking is made
  // of two things that can be told without listing the k^n ways: whether every enzyme is used, and how often the enzyme changes round the ring (a part flanked
  // by one enzyme on both sides is one that did not). So each LEVEL, the ways with one answer to both, is listed on its own, best level first, and the list is
  // cut inside the level where it runs out: every level before that one is complete. Within a level, the more even use of the enzymes first, then the order of listing.
  const out: number[][] = []
  const choicesAt = (j: number): number[] => (pinned[j] !== undefined ? [pinned[j] as number] : Array.from({ length: k }, (_, e) => e))
  const uses = (a: number[]) => Array.from({ length: k }, (_, e) => a.filter((x) => x === e).length)
  for (const everyUsed of [true, false]) {
    for (let changes = 0; changes <= junctions && out.length < limit; changes++) {
      const level: { a: number[]; fewest: number }[] = []
      const room = limit - out.length
      const cur: number[] = []
      const walk = (j: number, changed: number) => {
        if (level.length >= room || changed > changes) return
        if (j === junctions) {
          // the last junction meets the first one: the ring closes
          if (changed + (cur[junctions - 1] !== cur[0] ? 1 : 0) !== changes) return
          const u = uses(cur)
          if (u.every((n) => n > 0) === everyUsed) level.push({ a: cur.slice(), fewest: Math.min(...u) })
          return
        }
        for (const e of choicesAt(j)) {
          cur.push(e)
          walk(j + 1, changed + (j > 0 && cur[j] !== cur[j - 1] ? 1 : 0))
          cur.pop()
        }
      }
      walk(0, 0)
      level.sort((x, y) => y.fewest - x.fewest)
      for (const x of level) out.push(x.a)
    }
  }
  return out
}

/** All chosen enzymes in ONE tube; see the header. */
function planOnePot(prepared: PreparedParts, analyses: EnzymeAnalysis[], rules: CloningRules, options: TypeIISOptions, reports: EnzymeReport[], unusable: string[], deadline: number): CloningPlan | PlanFailure {
  const fail = (reason: string, details: string[] = []): PlanFailure => ({ failed: true, reason, details: [...unusable, ...details] })
  if (analyses.length < 2) return fail('a one-pot reaction needs at least two Type IIS enzymes: choose another one')
  const cutting = analyses.filter((a) => !a.report.cleanEverywhere)
  if (cutting.length) {
    return fail(
      `${cutting.map((a) => `${a.geo.name} (${a.report.sitesInConstruct} site${a.report.sitesInConstruct === 1 ? '' : 's'})`).join(', ')} would cut the finished construct; every enzyme in the tube must have no site in it`,
      reports.map((r) => `${r.enzyme}: sites per part ${r.sitesPerPart.join(', ')}; in the construct ${r.sitesInConstruct}`),
    )
  }
  const names = analyses.map((a) => a.geo.name.toLowerCase())
  const pinned: (number | undefined)[] = []
  for (let i = 0; i < prepared.parts.length; i++) {
    const wanted = options.junctionEnzymes?.[i]
    if (wanted === undefined) {
      pinned.push(undefined)
      continue
    }
    // by name; failing that an enzyme of the same cut (two chips may name one cut: SapI and LguI; the candidates keep one of them)
    let at = names.indexOf(wanted.toLowerCase())
    const wantedGeo = at < 0 ? enzymeGeometry(wanted) : null
    if (wantedGeo) at = analyses.findIndex((a) => cutKey(a.geo.enzyme) === cutKey(wantedGeo.enzyme))
    if (at < 0) return fail(`the enzyme ${wanted} chosen after ${prepared.parts[i].name} is not among the chosen enzymes`)
    pinned.push(at)
  }
  const molecules: Molecule[] = prepared.spans.map((s) => ({ id: s.id, name: s.name, start: s.start, length: s.length }))
  const templates = prepared.parts.map((_, i) => partTpl(prepared, i))
  const pins = prepared.parts.map((_, i) => options.overhangs?.[i])
  const tubeSites = analyses.map((a) => a.geo.site)
  const cache = new Map<string, CandidateSet>()
  const assignments = enzymeAssignments(prepared.parts.length, analyses.length, pinned)
  const reasons: string[] = []
  let fallback: CloningPlan | null = null
  let tried = 0
  for (const assign of assignments) {
    if (Date.now() > deadline) {
      reasons.push(`stopped after ${tried} of ${assignments.length} ways to give the junctions their enzymes (time budget)`)
      break
    }
    tried++
    const geos = assign.map((e) => analyses[e].geo)
    const label = geos.map((g) => g.name).join(' ')
    const res = designTube({ target: prepared.target, molecules, templates, closed: true, geo: geos[0], geos, tubeSites, cache, rules, pins })
    if (!res.ok) {
      reasons.push(`${label}: ${res.reason}${res.details.length ? ` (${res.details.join('; ')})` : ''}`)
      continue
    }
    const used: EnzymeGeometry[] = []
    for (const g of geos) if (!used.some((u) => u.name === g.name)) used.push(g)
    const plan = buildPlanFromTubes(prepared, [{ kind: 'typeIIS', stage: 1, label: 'Tube A', geo: used[0], geos: used, closed: true, design: res.design, outputId: null }], reports, [...unusable])
    if (isClean(plan)) return plan
    if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
    reasons.push(`${label}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
  }
  if (fallback) return fallback
  return { failed: true, reason: 'no one-pot plan reproduces the construct', details: [...unusable, ...[...new Set(reasons)].slice(0, 12)] }
}

/** Every way to take `k` of `items`, in the order of the list (the best-ranked first). */
function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = []
  const cur: T[] = []
  const walk = (from: number) => {
    if (cur.length === k) {
      out.push([...cur])
      return
    }
    for (let i = from; i <= items.length - (k - cur.length); i++) {
      cur.push(items[i])
      walk(i + 1)
      cur.pop()
    }
  }
  walk(0)
  return out
}

/**
 * One pot from a POOL of candidate enzymes (issue #191: every Type IIS enzyme is a candidate and the best are chosen). The tube is the smallest set of
 * the candidates that works, two enzymes first and then three, four; enzymes that cut the finished construct are not in it and are named in the plan.
 * An enzyme the user fixed for a junction is always in the tube.
 */
function planOnePotFromPool(prepared: PreparedParts, analyses: EnzymeAnalysis[], rules: CloningRules, options: TypeIISOptions, reports: EnzymeReport[], unusable: string[], deadline: number): CloningPlan | PlanFailure {
  const clean = analyses.filter((a) => a.report.cleanEverywhere)
  const cutting = analyses.filter((a) => !a.report.cleanEverywhere)
  const left = cutting.length
    ? [`${cutting.map((a) => `${a.geo.name} (${a.report.sitesInConstruct} site${a.report.sitesInConstruct === 1 ? '' : 's'})`).join(', ')} cut${cutting.length === 1 ? 's' : ''} the finished construct and ${cutting.length === 1 ? 'is' : 'are'} not in the tube`]
    : []
  const siteReports = reports.map((r) => `${r.enzyme}: sites per part ${r.sitesPerPart.join(', ')}; in the construct ${r.sitesInConstruct}`)
  const required: string[] = []
  for (const wanted of Object.values(options.junctionEnzymes ?? {})) {
    const geo = enzymeGeometry(wanted)
    const key = geo ? cutKey(geo.enzyme) : null
    if (key && !required.includes(key)) required.push(key)
  }
  for (const key of required) {
    if (!clean.some((a) => cutKey(a.geo.enzyme) === key)) {
      return { failed: true, reason: 'the enzyme chosen for a junction would cut the finished construct or cannot be used', details: [...unusable, ...left, ...siteReports] }
    }
  }
  if (clean.length < 2) return { failed: true, reason: 'a one-pot reaction needs at least two Type IIS enzymes without a site in the finished construct', details: [...unusable, ...left, ...siteReports] }

  const reasons: string[] = []
  let fallback: CloningPlan | null = null
  let tried = 0
  for (let k = Math.max(2, required.length); k <= Math.min(clean.length, 4); k++) {
    for (const tube of combinations(clean, k)) {
      if (!required.every((key) => tube.some((a) => cutKey(a.geo.enzyme) === key))) continue
      if (Date.now() > deadline) {
        reasons.push(`stopped after ${tried} tubes (time budget)`)
        return fallback ?? { failed: true, reason: 'no one-pot plan reproduces the construct', details: [...unusable, ...left, ...[...new Set(reasons)].slice(0, 12)] }
      }
      tried++
      const res = planOnePot(prepared, tube, rules, options, reports, [...unusable, ...left], deadline)
      if (isFailure(res)) {
        reasons.push(`${tube.map((a) => a.geo.name).join(' + ')}: ${res.reason}`)
        continue
      }
      if (isClean(res)) return res
      fallback = betterPlan(fallback, res)
      reasons.push(`${tube.map((a) => a.geo.name).join(' + ')}: the simulation finds something unintended`)
    }
  }
  if (fallback) return fallback
  return { failed: true, reason: 'no one-pot plan reproduces the construct', details: [...unusable, ...left, ...[...new Set(reasons)].slice(0, 12)] }
}

export function planTypeIIS(input: CloningPart[], options: TypeIISOptions = {}): CloningPlan | PlanFailure {
  const prepared = prepareParts(input)
  if ('failed' in prepared) return prepared
  const rules: CloningRules = { ...DEFAULT_RULES, ...(options.rules ?? {}) }
  const names = options.enzymes ?? DEFAULT_ENZYMES
  const analyses = analyseEnzymes(names, prepared)
  const reports = analyses.map((a) => a.report)
  const reasons: string[] = []
  const stages = options.stages ?? 'auto'
  const unusable = unusableEnzymes(names)
  const deadline = Date.now() + (options.timeBudgetMs ?? 30000)
  // a plan the simulation reproduces but flags something unintended in is kept while a clean one is looked for
  let fallback: CloningPlan | null = null

  if (stages === 'one-pot') return options.candidates ? planOnePotFromPool(prepared, analyses, rules, options, reports, unusable, deadline) : planOnePot(prepared, analyses, rules, options, reports, unusable, deadline)

  if (stages !== 'two-step') {
    for (const a of analyses) {
      if (!a.report.cleanEverywhere) continue
      const molecules: Molecule[] = prepared.spans.map((s) => ({ id: s.id, name: s.name, start: s.start, length: s.length }))
      const pins = prepared.parts.map((_, i) => options.overhangs?.[i])
      const res = designTube({ target: prepared.target, molecules, templates: prepared.parts.map((_, i) => partTpl(prepared, i)), closed: true, geo: a.geo, rules, pins })
      if (res.ok) {
        const plan = buildPlanFromTubes(prepared, [{ kind: 'typeIIS', stage: 1, label: 'Tube A', geo: a.geo, closed: true, design: res.design, outputId: null }], reports, [...unusable])
        if (stages === 'single' || isClean(plan)) return plan
        if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
        reasons.push(`${a.geo.name}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
        continue
      }
      reasons.push(`${a.geo.name} in one reaction: ${res.reason}${res.details.length ? ` (${res.details.join('; ')})` : ''}`)
    }
    if (!analyses.some((a) => a.report.cleanEverywhere)) reasons.push('no candidate enzyme is free of sites in the whole construct')
  }

  // The last reaction of every grouping closes the circle with an enzyme that has no site in the construct (designGrouping): with none, no grouping can
  // succeed, and designing the arcs of every one of the 2^n of them only to say so at the end was 3 s for ten parts and a minute for fourteen.
  const cannotClose = !analyses.some((a) => a.report.cleanEverywhere)
  if (stages !== 'single' && cannotClose) reasons.push('no enzyme without a site in the construct can close the circle')
  if (stages !== 'single' && !cannotClose) {
    const candidates: Iterable<number[][]> = options.groups ? [options.groups] : groupingsInOrder(prepared.parts.length)
    // one set of junction windows for the whole search (designChainTube)
    const candidateCache = new Map<string, CandidateSet>()
    let tried = 0
    for (const arcs of candidates) {
      if (Date.now() > deadline) {
        reasons.push(`stopped after ${tried} of ${options.groups ? 1 : groupingCount(prepared.parts.length)} ways to group the parts (time budget)`)
        break
      }
      tried++
      const tubes = designGrouping(prepared, arcs, analyses, rules, reasons, options.overhangs, candidateCache)
      if (!tubes) continue
      const plan = buildPlanFromTubes(prepared, tubes, reports, [...unusable])
      if (isClean(plan)) return plan
      if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
      reasons.push(`arcs ${arcs.map((a) => `(${a.map((i) => prepared.spans[i].name).join(' + ')})`).join(' | ')}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
      if (options.groups) return plan
    }
  }
  if (fallback) return fallback
  return {
    failed: true,
    reason: 'no Type IIS plan reproduces the construct',
    details: [...unusable, ...reports.map((r) => `${r.enzyme}: sites per part ${r.sitesPerPart.join(', ')}; in the construct ${r.sitesInConstruct}`), ...[...new Set(reasons)].slice(0, 12)],
  }
}
