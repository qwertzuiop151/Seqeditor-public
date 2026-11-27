// A hybrid plan: Type IIS where an enzyme has no site, Gibson where none has. This is the way out when every enzyme cuts somewhere in
// the construct (so no Type IIS reaction can join ALL parts): the circle is cut into arcs of neighbouring parts, each arc with an
// enzyme that has no site in it is joined by Type IIS in its own tube, and the arcs are joined into the circle by Gibson overlaps
// that ride on the outer primers of the arcs.
//
// The outer tail of an arc's tube is native sequence of the neighbouring arc; if it carries a recognition site of that tube's enzyme
// the primer is rejected (the amplicon would be cut at its end), and the next enzyme or the next grouping is tried.
import { circularPool, designGibsonTube, gibsonPrimers, outerTailsOf } from './gibsonPlan'
import { buildPlanFromTubes, type GMolecule, type PlannedTube } from './planTubes'
import type { Tpl } from './primerDesign'
import type { CandidateSet } from './typeIISDesign'
import { DEFAULT_ENZYMES, TUBE_LABELS, analyseEnzymes, arcMolecule, carryOf, designChainTube, groupingCount, groupingsInOrder, partTpl, prepareParts, unusableEnzymes } from './typeIISPlan'
import { betterPlan, isClean } from './planPreference'
import { DEFAULT_RULES, type CloningPart, type CloningPlan, type CloningRules, type PlanFailure } from './cloningTypes'

export interface HybridOptions {
  rules?: Partial<CloningRules>
  enzymes?: string[]
  /** The arcs as lists of part indices (neighbours, covering all parts). Default: searched. */
  groups?: number[][]
  /** The overhang chosen for a junction inside an arc (key = the junction after part i, 0-based). */
  overhangs?: Record<number, string>
  /** Stop searching groupings after this many milliseconds and say so (default 30 s). */
  timeBudgetMs?: number
}

export function planHybrid(input: CloningPart[], options: HybridOptions = {}): CloningPlan | PlanFailure {
  const prepared = prepareParts(input)
  if ('failed' in prepared) return prepared
  // Type IIS joins neighbours inside an arc and Gibson joins the arcs: that takes an arc of two parts beside at least one more molecule
  if (prepared.parts.length < 3) return { failed: true, reason: 'Type IIS + Gibson needs at least three parts (short parts carried in the primer of a neighbour do not count)', details: [] }
  const rules: CloningRules = { ...DEFAULT_RULES, ...(options.rules ?? {}) }
  const names = options.enzymes ?? DEFAULT_ENZYMES
  const analyses = analyseEnzymes(names, prepared)
  const unusable = unusableEnzymes(names)
  let fallback: CloningPlan | null = null
  const reports = analyses.map((a) => a.report)
  const { spans, parts, target } = prepared
  const reasons: string[] = []
  // A chosen overhang is kept only where its junction lies INSIDE an arc: between two arcs a Gibson overlap joins it. The groupings that
  // keep every choice are tried first, so the first clean plan is also one that keeps what was chosen (the others still come after them:
  // when no grouping can keep a choice, the plan is returned and the caller says that its choice is not kept).
  const chosen = Object.keys(options.overhangs ?? {}).map(Number)
  const keepsChoices = (arcs: number[][]) => chosen.every((u) => arcs.some((arc) => arc.some((p, k) => p === u && k < arc.length - 1)))
  // (one at a time: the ways to group 22 parts are millions, and they were all arrays before the first one was planned)
  function* searched(): Generator<number[][]> {
    if (!chosen.length) {
      yield* groupingsInOrder(parts.length)
      return
    }
    for (const arcs of groupingsInOrder(parts.length)) if (keepsChoices(arcs)) yield arcs
    for (const arcs of groupingsInOrder(parts.length)) if (!keepsChoices(arcs)) yield arcs
  }
  const candidates: Iterable<number[][]> = options.groups ? [options.groups] : searched()
  const deadline = Date.now() + (options.timeBudgetMs ?? 30000)
  // one set of junction windows for the whole search (designChainTube)
  const candidateCache = new Map<string, CandidateSet>()
  let tried = 0
  for (const arcs of candidates) {
    if (Date.now() > deadline) {
      reasons.push(`stopped after ${tried} of ${options.groups ? 1 : groupingCount(parts.length)} ways to group the parts (time budget)`)
      break
    }
    tried++
    // only arcs with several parts use an enzyme: a grouping of single parts is plain Gibson
    if (!arcs.some((a) => a.length > 1)) continue
    const arcMolecules: GMolecule[] = arcs.map((arc, ai) => arcMolecule(spans, arc, ai + 1))
    const arcSeqs = arcs.map((arc) => arc.map((i) => parts[i].sequence).join(''))
    const arcTemplates: (string | Tpl)[] = arcs.map((arc, ai) => (arc.length === 1 ? partTpl(prepared, arc[0]) : arcSeqs[ai]))
    const finalTube = designGibsonTube(prepared, 2, 'Tube Z', arcMolecules, arcTemplates, true, circularPool(target), [], rules, null, reasons)
    if (!finalTube) continue
    const outer = outerTailsOf(finalTube)
    const tubes: PlannedTube[] = []
    let ok = true
    let no = 0
    for (const [ai, arc] of arcs.entries()) {
      if (arc.length === 1) {
        const pair = gibsonPrimers(spans[arc[0]].name, partTpl(prepared, arc[0]), outer[ai].left, outer[ai].right, rules, reasons, carryOf(prepared, spans[arc[0]].id))
        if (!pair) {
          ok = false
          break
        }
        finalTube.primers[ai] = pair
        continue
      }
      const tube = designChainTube(prepared, arc, ai + 1, analyses, rules, `Tube ${TUBE_LABELS[no++]}`, outer[ai], reasons, options.overhangs, candidateCache)
      if (!tube) {
        ok = false
        break
      }
      tubes.push(tube)
    }
    if (!ok) continue
    finalTube.label = `Tube ${TUBE_LABELS[no]}`
    tubes.push(finalTube)
    const plan = buildPlanFromTubes(prepared, tubes, reports, [...unusable])
    if (isClean(plan)) return plan
    if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
    reasons.push(`arcs ${arcs.map((a) => `(${a.map((i) => spans[i].name).join(' + ')})`).join(' | ')}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
    if (options.groups) return plan
  }
  if (fallback) return fallback
  return {
    failed: true,
    reason: 'no Type IIS + Gibson plan reproduces the construct',
    details: [...unusable, ...reports.map((r) => `${r.enzyme}: sites per part ${r.sitesPerPart.join(', ')}; in the construct ${r.sitesInConstruct}`), ...[...new Set(reasons)].slice(0, 12)],
  }
}
