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
import { designTube } from './typeIISDesign'
import { enzymeGeometry, type EnzymeGeometry } from './enzymeGeometry'
import { type CandidateSet } from './typeIISWindows'
import { type Molecule } from './typeIISPrimers'
import { buildPlanFromTubes, partTemplates, reactionProduct, type PlannedTube, type PreparedParts, type TypeIISTube } from './planTubes'
import { betterPlan, isClean } from './planPreference'
import type { Tpl } from './primerDesign'
import { DEFAULT_ENZYMES, analyseEnzymes, cutKey, enzymeAssignments, unusableEnzymes, type EnzymeAnalysis } from './enzymeRanking'
import { TUBE_LABELS, arcMolecule, groupingsWithinBudget, moleculeOfSpan } from './groupings'
import { partTpl, prepareParts } from './prepareParts'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan, type CloningRules, type EnzymeReport, type PlanFailure } from './cloningTypes'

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
  /** The overhang chosen for a junction: key = the junction after part i (0-based; the last closes the circle), value = the bases. */
  overhangs?: Record<number, string>
  /** Stop searching groupings after this many milliseconds and say so (default 30 s). */
  timeBudgetMs?: number
}

/** Whether part `i` is made from annealed oligos (an annealed duplex is a molecule without primers: typeIISDesign.designTube). */
const madeOf = (prepared: PreparedParts, i: number): 'annealed' | undefined => (prepared.parts[i].madeBy === 'annealed' ? 'annealed' : undefined)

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
  const molecules: Molecule[] = arc.map((i) => moleculeOfSpan(spans[i]))
  const templates = arc.map((i) => partTpl(prepared, i))
  const outerPer = arc.map((_, k) => ({ left: k === 0 ? outer.left : '', right: k === arc.length - 1 ? outer.right : '' }))
  // Existing oligos at the chain's two ends, used as they are. An end that carries a tail (`outer`: the Gibson overlap of a hybrid plan, which rides on the outer primer of an arc) takes a primer designed with
  // that tail instead: an existing oligo would leave the overlap out and the reaction that closes the circle would find none (CloningPart.fixedForward: ignored where the end joins a neighbour).
  const startTakesOligo = (k: number) => k === 0 && !outer.left
  const endTakesOligo = (k: number) => k === arc.length - 1 && !outer.right
  const fixedOuter = arc.map((i, k) => ({
    left: startTakesOligo(k) ? prepared.parts[i].fixedForward : undefined,
    right: endTakesOligo(k) ? prepared.parts[i].fixedReverse : undefined,
    leftName: startTakesOligo(k) ? prepared.parts[i].fixedForwardName : undefined,
    rightName: endTakesOligo(k) ? prepared.parts[i].fixedReverseName : undefined,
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
  // An annealed duplex has no primers, so it can stand only where two neighbours present their ends to it: an arc of its own (the final reaction joins it), never inside a chain of several parts
  // (whose outer ends are PCR primers) and never at its end.
  const inChain = arcs.find((arc) => arc.length > 1 && arc.some((i) => prepared.parts[i].madeBy === 'annealed'))
  if (inChain) {
    reasons.push(`${inChain.map((i) => spans[i].name).join(' + ')}: an annealed duplex stands in an arc of its own, not inside a chain of parts joined in an earlier reaction`)
    return null
  }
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
    const res = designTube({ target, molecules: finalMolecules, templates: finalTemplates, closed: true, geo: a.geo, rules, pins, made: arcs.map((arc) => (arc.length === 1 ? madeOf(prepared, arc[0]) : undefined)) })
    if (res.ok) {
      tubes.push({ kind: 'typeIIS', stage: 2, label: `Tube ${TUBE_LABELS[tubeNo]}`, geo: a.geo, closed: true, design: res.design, outputId: null })
      return tubes
    }
    reasons.push(`final reaction with ${a.geo.name}: ${res.reason}`)
  }
  reasons.push('no enzyme without a site in the construct can close the circle')
  return null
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
  const molecules: Molecule[] = prepared.spans.map(moleculeOfSpan)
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
    const res = designTube({ target: prepared.target, molecules, templates, closed: true, geo: geos[0], geos, tubeSites, cache, rules, pins, made: prepared.parts.map((_, i) => madeOf(prepared, i)) })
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
      const molecules: Molecule[] = prepared.spans.map(moleculeOfSpan)
      const pins = prepared.parts.map((_, i) => options.overhangs?.[i])
      const res = designTube({ target: prepared.target, molecules, templates: prepared.parts.map((_, i) => partTpl(prepared, i)), closed: true, geo: a.geo, rules, pins, made: prepared.parts.map((_, i) => madeOf(prepared, i)) })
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
  // why one reaction was not taken (only where the steps are on Automatic): the window says it beside the steps
  const whyNotOneReaction = stages === 'auto' ? (reasons.length ? [...new Set(reasons)].slice(0, 6) : ['one reaction with all parts together could not be designed']) : []
  if (stages !== 'single' && !cannotClose) {
    // one set of junction windows for the whole search (designChainTube)
    const candidateCache = new Map<string, CandidateSet>()
    for (const arcs of groupingsWithinBudget(prepared.parts.length, deadline, reasons)) {
      const tubes = designGrouping(prepared, arcs, analyses, rules, reasons, options.overhangs, candidateCache)
      if (!tubes) continue
      const built = buildPlanFromTubes(prepared, tubes, reports, [...unusable])
      const plan = whyNotOneReaction.length ? { ...built, twoStepsBecause: whyNotOneReaction } : built
      if (isClean(plan)) return plan
      if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
      reasons.push(`arcs ${arcs.map((a) => `(${a.map((i) => prepared.spans[i].name).join(' + ')})`).join(' | ')}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
    }
  }
  if (fallback) return fallback
  return {
    failed: true,
    reason: 'no Type IIS plan reproduces the construct',
    details: [...unusable, ...reports.map((r) => `${r.enzyme}: sites per part ${r.sitesPerPart.join(', ')}; in the construct ${r.sitesInConstruct}`), ...[...new Set(reasons)].slice(0, 12)],
  }
}
