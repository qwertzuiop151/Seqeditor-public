// The entry point of the cloning planners: parts in, plan (or the reason there is none) out.
//
// Parts too short to be amplified (an RBS, a linker, a tag) are carried on the 5' tail of a neighbour's primer (carryParts.ts); if no plan
// exists, parts whose ends take no primer are carried too. Every way to hand them to their neighbours is planned and the best plan wins.
import { planGibson, type GibsonOptions } from './gibsonPlan'
import { planHybrid, type HybridOptions } from './hybridPlan'
import { cutKey } from './enzymeRanking'
import { planTypeIIS, type TypeIISOptions } from './typeIISPlan'
import { prepareParts } from './prepareParts'
import { enzymeGeometry } from './enzymeGeometry'
import { MAX_CARRIED, carriedVariants, carriesAtAnEnd, primerObstacles, tooShortToAmplify, unprimableButCarriable, type CarriedVariant } from './carryParts'
import { betterPlan, comparePlans, isClean } from './planPreference'
import { cleanBases } from '../../util/dna'
import { DEFAULT_RULES, type CloningPart, type CloningPlan, type CloningRules, type PlanFailure } from './cloningTypes'

export type Chemistry = 'gibson' | 'typeIIS' | 'hybrid'

export interface PlanOptions {
  chemistry: Chemistry
  gibson?: GibsonOptions
  typeIIS?: TypeIISOptions
  hybrid?: HybridOptions
}

const rulesOf = (o: PlanOptions): CloningRules => ({ ...DEFAULT_RULES, ...((o.chemistry === 'gibson' ? o.gibson?.rules : o.chemistry === 'hybrid' ? o.hybrid?.rules : o.typeIIS?.rules) ?? {}) })

function dispatchOnce(parts: CloningPart[], options: PlanOptions, overhangs: Record<number, string> | undefined, budgetMs: number | undefined, junctionEnzymes?: Record<number, string>): CloningPlan | PlanFailure {
  if (options.chemistry === 'gibson') return planGibson(parts, { ...options.gibson, timeBudgetMs: budgetMs ?? options.gibson?.timeBudgetMs })
  if (options.chemistry === 'hybrid') return planHybrid(parts, { ...options.hybrid, overhangs, timeBudgetMs: budgetMs ?? options.hybrid?.timeBudgetMs })
  return planTypeIIS(parts, { ...options.typeIIS, overhangs, junctionEnzymes, timeBudgetMs: budgetMs ?? options.typeIIS?.timeBudgetMs })
}

/** The oligos of the lab's tables that are the plain primer of an end of a part (CloningPart.plainForward / plainReverse), by their bases. */
const plainOligoBases = (parts: CloningPart[]): Set<string> => new Set(parts.flatMap((p) => [p.plainForward, p.plainReverse]).filter((o): o is string => !!o).map((o) => cleanBases(o)))
const withoutPlainOligos = (parts: CloningPart[]): CloningPart[] => parts.map((p) => ({ ...p, plainForward: undefined, plainReverse: undefined, plainForwardName: undefined, plainReverseName: undefined }))

/**
 * Run one chemistry on parts as the planners read them (carried parts already folded in). `budgetMs` caps its search for groupings.
 *
 * An oligo of the lab's tables that is the plain primer of an end is taken by the Gibson planners wherever that end carries no overlap. That is a preference, never a reason for a worse
 * plan: where the plan that uses such an oligo is not clean (the simulation finds a second PCR product, two primers that cross), the parts are planned once more with new primers only and
 * the better of the two plans is the answer.
 */
function dispatch(parts: CloningPart[], options: PlanOptions, overhangs: Record<number, string> | undefined, budgetMs: number | undefined, junctionEnzymes?: Record<number, string>): CloningPlan | PlanFailure {
  const result = dispatchOnce(parts, options, overhangs, budgetMs, junctionEnzymes)
  if (options.chemistry === 'typeIIS' || 'failed' in result || isClean(result)) return result
  const plain = plainOligoBases(parts)
  if (!result.primers.some((p) => p.existing && plain.has(p.sequence.toUpperCase()))) return result
  const bare = dispatchOnce(withoutPlainOligos(parts), options, overhangs, budgetMs, junctionEnzymes)
  return 'failed' in bare ? result : betterPlan(result, bare)
}

/** The same enzyme: one name, or two names of one cut (SapI and LguI cut alike, so a junction pinned to either is cut by that enzyme). */
function sameEnzyme(a: string | undefined, b: string): boolean {
  if (!a) return false
  if (a.toLowerCase() === b.toLowerCase()) return true
  const ga = enzymeGeometry(a)
  const gb = enzymeGeometry(b)
  return !!ga && !!gb && cutKey(ga.enzyme) === cutKey(gb.enzyme)
}

/**
 * A pin keyed by the junction after a part of the user's list, moved to the junction after the molecule that part ends. A junction that
 * lies inside a molecule (between a carried part and the part that carries it) is no junction in this variant: the pin cannot be kept and
 * the variant is not used, so that a chosen overhang is never silently dropped.
 */
function movePins(pins: Record<number, string> | undefined, members: number[][]): { pins?: Record<number, string>; lost: number[] } {
  if (!pins) return { lost: [] }
  const out: Record<number, string> = {}
  const lost: number[] = []
  for (const [u, seq] of Object.entries(pins)) {
    const j = members.findIndex((m) => m[m.length - 1] === Number(u))
    if (j >= 0) out[j] = seq
    else lost.push(Number(u))
  }
  return { pins: out, lost }
}

const oligoLength = (p: CloningPlan) => p.primers.reduce((a, x) => a + x.sequence.length, 0)
/**
 * Better of two plans (two ways to carry the short parts): by the ranking the planners use (planPreference.ts: clean first, then a circle that equals the construct, then fewer
 * simulation problems, then fewer oligos), and of two plans that rank alike the one with fewer oligo bases in all. The ways to carry have no order of their own to prefer, so this
 * tie goes to the cheaper one; the planners keep the plan they found first, which is the one of the better enzyme or grouping.
 */
export function better(a: CloningPlan | null, b: CloningPlan): CloningPlan {
  if (!a) return b
  const ranked = comparePlans(b, a)
  if (ranked !== 0) return ranked < 0 ? b : a
  return oligoLength(b) < oligoLength(a) ? b : a
}

/**
 * A chosen overhang is a promise: a plan that does not carry it at the junction after that part is no answer to what was asked (a Gibson
 * overlap joins that junction, or it lies inside a short part carried in a primer). Returns what is wrong, or null.
 */
function pinsBroken(plan: CloningPlan, pins: Record<number, string> | undefined, parts: CloningPart[], enzymePins?: Record<number, string>): string | null {
  // a chosen enzyme is a promise too (one pot: the enzyme that cuts a junction)
  for (const [u, name] of Object.entries(enzymePins ?? {})) {
    const j = plan.junctions.find((x) => x.afterPart === Number(u))
    const who = parts[Number(u)]?.name ?? 'a part'
    if (!j) return `the enzyme ${name} chosen after ${who} cannot be kept: that junction lies inside a short part carried in a primer`
    if (!sameEnzyme(j.enzyme, name)) return `the enzyme ${name} chosen after ${who} is not the one the plan uses (${j.enzyme ?? 'none'})`
  }
  for (const [u, seq] of Object.entries(pins ?? {})) {
    const name = parts[Number(u)]?.name ?? 'a part'
    const j = plan.junctions.find((x) => x.afterPart === Number(u))
    if (!j) return `the overhang ${seq} chosen after ${name} cannot be kept: that junction lies inside a short part carried in a primer`
    if (j.kind !== 'overhang') return `the overhang ${seq} chosen after ${name} cannot be kept: this plan joins that junction by an overlap`
    if (j.sequence.toUpperCase() !== seq.toUpperCase()) return `the overhang ${seq} chosen after ${name} is not the one the plan uses (${j.sequence})`
  }
  return null
}

/**
 * The plan for the parts with `carried` riding in a neighbour's primer, every way of carrying them planned and the best plan kept. `roundTheOrigin`: the ways list order does not offer (a short part
 * at an end of the list on the part on the other side of the origin, see carryParts.ts); only those are planned, because the others were planned when the plan was asked for without it.
 */
function planWithCarried(parts: CloningPart[], carried: Set<string>, options: PlanOptions, roundTheOrigin = false): CloningPlan | PlanFailure {
  const pins = options.chemistry === 'typeIIS' ? options.typeIIS?.overhangs : options.chemistry === 'hybrid' ? options.hybrid?.overhangs : undefined
  const enzymePins = options.chemistry === 'typeIIS' ? options.typeIIS?.junctionEnzymes : undefined
  if (!carried.size) {
    const result = dispatch(parts, options, pins, undefined, enzymePins)
    const broken = 'failed' in result ? null : pinsBroken(result, pins, parts, enzymePins)
    return broken ? { failed: true, reason: broken, details: [] } : result
  }
  const all = carriedVariants(parts, carried, roundTheOrigin)
  if (typeof all === 'string') return { failed: true, reason: `${[...carried].map((id) => parts.find((p) => p.id === id)?.name ?? id).join(', ')}: ${all}`, details: [] }
  const inListOrder = roundTheOrigin ? carriedVariants(parts, carried) : []
  const done = new Set(Array.isArray(inListOrder) ? inListOrder.map((v) => JSON.stringify(v.members)) : [])
  const variants = all.filter((v) => !done.has(JSON.stringify(v.members)))
  if (!variants.length) return { failed: true, reason: 'no way round the origin', details: [] }
  const deadline = Date.now() + 30000
  let best: CloningPlan | null = null
  // The first refusal of a way that COULD keep what was chosen (it was planned, and failed) is the one that tells the user what is wrong; a way that
  // cannot keep a choice at all (the chosen junction lies inside a carried part) is only a note beside it.
  let firstFailure: PlanFailure | null = null
  let cannotKeep: PlanFailure | null = null
  for (const [k, v] of variants.entries()) {
    const budget = Math.max(1500, Math.floor((deadline - Date.now()) / (variants.length - k)))
    const moved = movePins(pins, v.members)
    const movedEnzymes = movePins(enzymePins, v.members)
    if (movedEnzymes.lost.length) {
      if (!cannotKeep) cannotKeep = { failed: true, reason: `the enzyme chosen after ${parts[movedEnzymes.lost[0]]?.name ?? 'a part'} cannot be kept: that junction lies inside a short part carried in a primer`, details: [describeCarry(v)] }
      continue
    }
    if (moved.lost.length) {
      if (!cannotKeep) cannotKeep = { failed: true, reason: `the overhang chosen after ${parts[moved.lost[0]]?.name ?? 'a part'} cannot be kept: that junction lies inside a short part carried in a primer`, details: [describeCarry(v)] }
      continue
    }
    const planned = dispatch(v.parts, options, moved.pins, budget, movedEnzymes.pins)
    if ('failed' in planned) {
      if (!firstFailure) firstFailure = { ...planned, details: [describeCarry(v), ...planned.details] }
      continue
    }
    const result = inListNumbering(planned, v.members)
    const broken = pinsBroken(result, pins, parts, enzymePins)
    if (broken) {
      if (!firstFailure) firstFailure = { failed: true, reason: broken, details: [describeCarry(v)] }
      continue
    }
    best = better(best, result)
  }
  if (best) return best
  if (firstFailure && cannotKeep) return { ...firstFailure, details: [...firstFailure.details, `${cannotKeep.reason} (${cannotKeep.details.join('; ')})`] }
  return firstFailure ?? cannotKeep ?? { failed: true, reason: 'no plan', details: [] }
}

/**
 * The plan with the junctions told by the index of the part in the USER's list. The planners count the parts in the order of the molecules they were given; a way of carrying that goes round the
 * origin gives them the molecules in another order (members = for each molecule, the user's indices of the parts in it), so that the junction after the n-th of them is after another part of the list.
 */
function inListNumbering(plan: CloningPlan, members: number[][]): CloningPlan {
  const order = members.flat()
  if (order.every((u, r) => u === r)) return plan
  return { ...plan, junctions: plan.junctions.map((j) => (j.afterPart === undefined ? j : { ...j, afterPart: order[j.afterPart] })) }
}

const describeCarry = (v: CarriedVariant): string => `carried in a neighbour's primer: ${v.carriedBy.map((c) => `${c.part} by ${c.host}`).join(', ')}`

/** The same options with the G/C rules turned from stops into labels (see CloningRules.allowRuleMisses). */
function acceptingRuleMisses(options: PlanOptions): PlanOptions {
  const on = { allowRuleMisses: true }
  return {
    ...options,
    gibson: { ...options.gibson, rules: { ...options.gibson?.rules, ...on } },
    typeIIS: { ...options.typeIIS, rules: { ...options.typeIIS?.rules, ...on } },
    hybrid: { ...options.hybrid, rules: { ...options.hybrid?.rules, ...on } },
  }
}

/**
 * The lab's G/C rules choose between candidates, they do not condemn a design (a primer that misses them is not thereby predicted to fail
 * at the bench; five of the fourteen primers of the five verified Gibson builds miss the clamp rule). So the plan that passes every rule AND
 * that the simulation calls clean is looked for first and returned when it exists, exactly as before; otherwise (no plan at all, or only a plan
 * whose simulation reports something) it is looked for again with the misses accepted, and every miss is then named on its primer or junction.
 * Where there was no plan the second pass is the answer, its failure included; where there was one that is not clean, the second pass replaces
 * it only with a clean plan (28.11.2026: a plan with a simulation problem is no reason to withhold a clean one that merely misses a G/C rule).
 */
export function planCloning(parts: CloningPart[], options: PlanOptions): CloningPlan | PlanFailure {
  // parts that cannot be read at all (no bases, a base outside ACGT, a template that does not carry the part) are refused by name before anything is carried
  const check = prepareParts(parts)
  if ('failed' in check) return check
  const strict = planOnce(parts, options)
  if (rulesOf(options).allowRuleMisses) return strict
  if (!('failed' in strict) && isClean(strict)) return strict
  const soft = planOnce(parts, acceptingRuleMisses(options))
  // the second failure names what is left in the way once the G/C rules no longer are
  if ('failed' in strict) return soft
  return !('failed' in soft) && isClean(soft) ? soft : strict
}

function planOnce(parts: CloningPart[], options: PlanOptions): CloningPlan | PlanFailure {
  const rules = rulesOf(options)
  const short = tooShortToAmplify(parts, rules)
  // Every fragment costs: colonies fall exponentially with the number of fragments, and the lab carries its short parts (a 60 bp linker, a
  // 25 bp cassette) in the primers of a neighbour. So a part of up to MAX_CARRIED bases rides on a neighbour's primer when a clean plan
  // with it exists; otherwise the plan below, which carries only what cannot be amplified.
  const preferred = new Set(parts.filter((p) => cleanBases(p.sequence).length <= MAX_CARRIED).map((p) => p.id))
  let carriedAll: CloningPlan | null = null
  if (preferred.size > short.size) {
    const p = planWithCarried(parts, preferred, options)
    if (!('failed' in p)) {
      if (isClean(p)) return p
      carriedAll = p
    }
  }
  const first = planWithCarried(parts, short, options)
  if (!('failed' in first)) return carriedAll ? better(carriedAll, first) : first
  // no plan: carry the parts whose ends take no primer as well, if a tail can hold them
  const more = unprimableButCarriable(parts, short, rules)
  const second = more.size ? planWithCarried(parts, new Set([...short, ...more]), options) : null
  if (second && !('failed' in second)) return carriedAll ? better(carriedAll, second) : second
  if (carriedAll) return carriedAll
  // A circle has no first part (core [10]: the same circle planned or not depending on which part the list started with). With no plan any other way, the short parts at the two ends of the list
  // are one run round the origin and may ride on the part on the other side too: the plan then starts at its first molecule, a rotation of the list's circle.
  for (const set of [preferred, short, new Set([...short, ...more])]) {
    if (!set.size || !carriesAtAnEnd(parts, set)) continue
    const round = planWithCarried(parts, set, options, true)
    if (!('failed' in round)) return round
  }
  return explain(parts, rules, first)
}

/**
 * Name what blocks the plan when it is a part: a part too long to ride on a neighbour's primer whose end takes no primer by the lab's
 * rules stops every chemistry, and the planners' own details (one line per enzyme and grouping tried) bury it. The planners' reason and
 * details stay, behind the sentence that says what to change.
 */
function explain(parts: CloningPart[], rules: CloningRules, failure: PlanFailure): PlanFailure {
  const blockers: string[] = []
  for (const p of parts) {
    const len = cleanBases(p.sequence).length
    if (len <= MAX_CARRIED) continue
    const o = primerObstacles(p, rules)
    // "no annealing part of 20 to 95 nt passes (fewer than 10 G/C)" -> "fewer than 10 G/C"
    const cause = (r: string) => r.replace(/^no annealing part of \d+ to \d+ nt passes \(/, '').replace(/\)$/, '')
    const ends = [o.forward ? `at its start (${cause(o.forward)})` : '', o.reverse ? `at its end (${cause(o.reverse)})` : ''].filter(Boolean)
    if (ends.length) blockers.push(`${p.name} (${len} bp): no annealing part passes ${ends.join(' or ')}; too long to be carried in the primer of a neighbour (limit ${MAX_CARRIED} bp)`)
  }
  if (blockers.length) return { failed: true, reason: blockers.join('; '), details: [failure.reason, ...failure.details] }
  // an overhang the user chose that no junction can read: say that first, not as the twelfth line of a list
  const pin = failure.details.find((d) => /chosen overhang/.test(d))
  if (pin) return { failed: true, reason: pin, details: [failure.reason, ...failure.details.filter((d) => d !== pin)] }
  return failure
}
