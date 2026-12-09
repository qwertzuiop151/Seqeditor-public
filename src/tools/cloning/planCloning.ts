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
import { carriedVariants, carriesAtAnEnd, primerObstacles, tooShortToAmplify, unprimableButCarriable, unprimableButSplittable, type CarriedVariant } from './carryParts'
import { MADE_BY_PHRASE, fixLabel, waysToOffer } from './shortParts'
import { refusedWay, withOverlapExtension } from './madeParts'
import { betterPlan, comparePlans, isClean } from './planPreference'
import { cleanBases } from '../../util/dna'
import { DEFAULT_RULES, type CloningPart, type CloningPlan, type CloningRules, type PlanFailure, type PlanFix } from './cloningTypes'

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
function movePins<T = string>(pins: Record<number, T> | undefined, variant: Pick<CarriedVariant, 'members' | 'endsInsidePart'>): { pins?: Record<number, T>; lost: number[] } {
  if (!pins) return { lost: [] }
  const out: Record<number, T> = {}
  const lost: number[] = []
  for (const [u, seq] of Object.entries(pins)) {
    // a molecule that ends inside a part (the first piece of a part carried half on each neighbour) has no junction after a part of the list at its end
    const j = variant.members.findIndex((m, k) => !variant.endsInsidePart[k] && m[m.length - 1] === Number(u))
    if (j >= 0) out[j] = seq
    else lost.push(Number(u))
  }
  return { pins: out, lost }
}

const oligoLength = (p: CloningPlan) => p.primers.reduce((a, x) => a + x.sequence.length, 0)
const longestOligo = (p: CloningPlan) => p.primers.reduce((a, x) => Math.max(a, x.sequence.length), 0)
/** Whether a part of the plan is carried half on each neighbour (a member that is only a piece of its part). */
const hasSplitPart = (p: CloningPlan) => !!p.parts?.some((s) => s.members?.some((m) => m.whole !== undefined))
/**
 * Better of two plans (two ways to carry the short parts): by the ranking the planners use (planPreference.ts: clean first, then a circle that equals the construct, then fewer
 * simulation problems, then fewer oligos), and of two plans that rank alike the one with fewer oligo bases in all. The ways to carry have no order of their own to prefer, so this
 * tie goes to the cheaper one; the planners keep the plan they found first, which is the one of the better enzyme or grouping.
 * Where a part is carried half on each neighbour the ways differ in where it is cut: of plans that rank alike, the one whose longest oligo is shorter wins first (the two primers then
 * carry the same load, and an oligo over 100 nt is not wanted), then the one with fewer oligo bases.
 */
export function better(a: CloningPlan | null, b: CloningPlan): CloningPlan {
  if (!a) return b
  const ranked = comparePlans(b, a)
  if (ranked !== 0) return ranked < 0 ? b : a
  if ((hasSplitPart(a) || hasSplitPart(b)) && longestOligo(a) !== longestOligo(b)) return longestOligo(b) < longestOligo(a) ? b : a
  return oligoLength(b) < oligoLength(a) ? b : a
}

/**
 * A chosen overhang is a promise: a plan that does not carry it at the junction after that part is no answer to what was asked (a Gibson
 * overlap joins that junction, or it lies inside a short part carried in a primer). Returns what is wrong, or null.
 */
function pinsBroken(plan: CloningPlan, pins: Record<number, string> | undefined, parts: CloningPart[], enzymePins?: Record<number, string>, overlapPins?: Record<number, 'left' | 'right'>): string | null {
  // a chosen side of an overlap is a promise too (Gibson: the amplicon whose primer carries the overlap at a junction)
  for (const [u, side] of Object.entries(overlapPins ?? {})) {
    const who = parts[Number(u)]?.name ?? 'a part'
    const j = plan.junctions.find((x) => x.afterPart === Number(u))
    if (!j) return `the side of the overlap chosen after ${who} cannot be kept: that junction lies inside a short part carried in a primer`
    if (j.kind !== 'overlap') return `the side of the overlap chosen after ${who} cannot be kept: this plan joins that junction by an overhang`
    if (j.overlapOn !== side) return `the side of the overlap chosen after ${who} is not the one the plan uses`
  }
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
function planWithCarried(parts: CloningPart[], carried: Set<string>, options: PlanOptions, roundTheOrigin = false, split: ReadonlySet<string> = new Set()): CloningPlan | PlanFailure {
  const pins = options.chemistry === 'typeIIS' ? options.typeIIS?.overhangs : options.chemistry === 'hybrid' ? options.hybrid?.overhangs : undefined
  const enzymePins = options.chemistry === 'typeIIS' ? options.typeIIS?.junctionEnzymes : undefined
  const overlapPins = options.chemistry === 'gibson' ? options.gibson?.overlapOn : undefined
  if (!carried.size) {
    const result = dispatch(parts, options, pins, undefined, enzymePins)
    const broken = 'failed' in result ? null : pinsBroken(result, pins, parts, enzymePins, overlapPins)
    return broken ? { failed: true, reason: broken, details: [] } : result
  }
  const rules = rulesOf(options)
  const all = carriedVariants(parts, carried, roundTheOrigin, split, rules)
  if (typeof all === 'string') return { failed: true, reason: `${[...carried].map((id) => parts.find((p) => p.id === id)?.name ?? id).join(', ')}: ${all}`, details: [] }
  const inListOrder = roundTheOrigin ? carriedVariants(parts, carried, false, split, rules) : []
  const done = new Set(Array.isArray(inListOrder) ? inListOrder.map((v) => v.key) : [])
  const variants = all.filter((v) => !done.has(v.key))
  if (!variants.length) return { failed: true, reason: 'no way round the origin', details: [] }
  const deadline = Date.now() + 30000
  let best: CloningPlan | null = null
  // The first refusal of a way that COULD keep what was chosen (it was planned, and failed) is the one that tells the user what is wrong; a way that
  // cannot keep a choice at all (the chosen junction lies inside a carried part) is only a note beside it.
  let firstFailure: PlanFailure | null = null
  let cannotKeep: PlanFailure | null = null
  for (const [k, v] of variants.entries()) {
    const budget = Math.max(1500, Math.floor((deadline - Date.now()) / (variants.length - k)))
    const moved = movePins(pins, v)
    const movedEnzymes = movePins(enzymePins, v)
    const movedOverlap = movePins(overlapPins, v)
    if (movedOverlap.lost.length) {
      if (!cannotKeep) cannotKeep = { failed: true, reason: `the side of the overlap chosen after ${parts[movedOverlap.lost[0]]?.name ?? 'a part'} cannot be kept: that junction lies inside a short part carried in a primer`, details: [describeCarry(v)] }
      continue
    }
    if (movedEnzymes.lost.length) {
      if (!cannotKeep) cannotKeep = { failed: true, reason: `the enzyme chosen after ${parts[movedEnzymes.lost[0]]?.name ?? 'a part'} cannot be kept: that junction lies inside a short part carried in a primer`, details: [describeCarry(v)] }
      continue
    }
    if (moved.lost.length) {
      if (!cannotKeep) cannotKeep = { failed: true, reason: `the overhang chosen after ${parts[moved.lost[0]]?.name ?? 'a part'} cannot be kept: that junction lies inside a short part carried in a primer`, details: [describeCarry(v)] }
      continue
    }
    // the chosen sides of the overlaps, in the numbering of the molecules of this way of carrying
    const variantOptions: PlanOptions = overlapPins ? { ...options, gibson: { ...options.gibson, overlapOn: movedOverlap.pins } } : options
    const planned = dispatch(v.parts, variantOptions, moved.pins, budget, movedEnzymes.pins)
    if ('failed' in planned) {
      if (!firstFailure) firstFailure = { ...planned, details: [describeCarry(v), ...planned.details] }
      continue
    }
    const result = inListNumbering(planned, v.members)
    const broken = pinsBroken(result, pins, parts, enzymePins, overlapPins)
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

/** Who carries whom in one way of carrying, for the details of a failure; a part carried half on each neighbour is named once with both. */
const describeCarry = (v: CarriedVariant): string => {
  const hosts = new Map<string, string[]>()
  for (const c of v.carriedBy) hosts.set(c.part, [...(hosts.get(c.part) ?? []), c.host])
  return `carried in a neighbour's primer: ${[...hosts].map(([part, by]) => `${part} by ${by.join(' and ')}`).join(', ')}`
}

/** The same options with some rules changed, in every chemistry. */
function withRules(options: PlanOptions, on: Partial<CloningRules>): PlanOptions {
  return {
    ...options,
    gibson: { ...options.gibson, rules: { ...options.gibson?.rules, ...on } },
    typeIIS: { ...options.typeIIS, rules: { ...options.typeIIS?.rules, ...on } },
    hybrid: { ...options.hybrid, rules: { ...options.hybrid?.rules, ...on } },
  }
}

/** The same options with the G/C rules turned from stops into labels (see CloningRules.allowRuleMisses). */
const acceptingRuleMisses = (options: PlanOptions): PlanOptions => withRules(options, { allowRuleMisses: true })

/**
 * Would a 3' end that is not unique give any part an annealing part it has no other way? True where an end of a part takes no primer by the G/C rules taken as labels (the second pass) and does take
 * one once the uniqueness is a label too (CloningRules.allowSharedEnds). Where it is false the last attempt of planCloning cannot change a failure, and is not made.
 */
function sharedEndsHelp(parts: CloningPart[], rules: CloningRules): boolean {
  const soft = { ...rules, allowRuleMisses: true, allowSharedEnds: false }
  const shared = { ...soft, allowSharedEnds: true }
  return parts.some((p) => {
    if (p.madeBy === 'annealed') return false
    const before = primerObstacles(p, soft)
    if (!before.forward && !before.reverse) return false
    const after = primerObstacles(p, shared)
    return (!!before.forward && !after.forward) || (!!before.reverse && !after.reverse)
  })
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
  // a way the user chose for a part (annealed oligos, overlap extension) that does not apply to its length or to the method is refused with the reason, never planned as something else
  const refused = refusedWay(parts, options.chemistry, rulesOf(options))
  if (refused) return refused
  const plain = planInTwoPasses(parts, options, false)
  if (!('failed' in plain)) return plain
  // No plan at all, in neither pass: the dead end of a part that no PCR makes and that one neighbour cannot carry. A part of more than `maxCarried` and up to `maxSplitPart` bases is then carried half on
  // each neighbour (carryParts.ts). Every plan that exists without it is the same as before: it is asked only where there is none, and only where such a part stands in the list.
  const rules = rulesOf(options)
  const splittable = parts.some((p) => !p.madeBy && cleanBases(p.sequence).length > rules.maxCarried && cleanBases(p.sequence).length <= rules.maxSplitPart)
  const split = splittable ? planInTwoPasses(parts, options, true) : plain
  if (!('failed' in split)) return split
  // Still no plan, and an end that takes no primer only because its 3' end is not unique (a part of a mitogenome, which lies in a repeat of its template: issues #243 and #240): the last attempt takes the
  // best candidate for such an end and labels its primer with the number of sites its 3' end matches (CloningRules.allowSharedEnds). It comes after every way to carry the part, which is better than a
  // PCR whose primers bind twice, and its failure, where it fails, names what is still in the way.
  if (rules.allowSharedEnds || !sharedEndsHelp(parts, rules)) return split
  const last = planInTwoPasses(parts, withRules(options, { allowSharedEnds: true }), splittable)
  // where it fails too, what the attempts before it found stays in the details (a chosen overhang that the carried part took away, for one)
  return 'failed' in last && split.reason !== last.reason ? { ...last, details: [...last.details, `without a shared 3′ end: ${split.reason}`] } : last
}

/**
 * The strict pass and, where it gives no clean plan, the pass that accepts the misses of the G/C rules (see planCloning); `splitting` lets a part of more than `maxCarried` bases be carried half on each
 * neighbour. The tiles of an overlap-extension part are placed once the planners have designed its outer primers (madeParts.ts); a part that cannot be tiled is a blocker with its number.
 */
function planInTwoPasses(parts: CloningPart[], options: PlanOptions, splitting: boolean): CloningPlan | PlanFailure {
  const finished = (plan: CloningPlan | PlanFailure, o: PlanOptions) => ('failed' in plan ? plan : withOverlapExtension(plan, parts, rulesOf(o)))
  const strict = finished(planOnce(parts, options, splitting), options)
  if (rulesOf(options).allowRuleMisses) return strict
  if (!('failed' in strict) && isClean(strict)) return strict
  const soft = finished(planOnce(parts, acceptingRuleMisses(options), splitting), acceptingRuleMisses(options))
  // the second failure names what is left in the way once the G/C rules no longer are
  if ('failed' in strict) return soft
  return !('failed' in soft) && isClean(soft) ? soft : strict
}

function planOnce(parts: CloningPart[], options: PlanOptions, splitting: boolean): CloningPlan | PlanFailure {
  const rules = rulesOf(options)
  // Whether the ends of a part take a primer is asked as ever, without the label of a shared 3' end: a part of up to `maxSplitPart` bases that stands twice in its source is carried on its neighbours' primers
  // (below), also in the last attempt, where only the parts that cannot be carried get the primers of a shared end
  const carryRules = { ...rules, allowSharedEnds: false }
  const short = tooShortToAmplify(parts, carryRules)
  // Every fragment costs: colonies fall exponentially with the number of fragments, and the lab carries its short parts (a 60 bp linker, a
  // 25 bp cassette) in the primers of a neighbour. So a part of up to `maxCarried` bases rides on a neighbour's primer when a clean plan
  // with it exists; otherwise the plan below, which carries only what cannot be amplified. A part made another way (`madeBy`) is never carried.
  const preferred = new Set(parts.filter((p) => !p.madeBy && cleanBases(p.sequence).length <= rules.maxCarried).map((p) => p.id))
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
  const more = unprimableButCarriable(parts, short, carryRules)
  const second = more.size ? planWithCarried(parts, new Set([...short, ...more]), options) : null
  if (second && !('failed' in second)) return carriedAll ? better(carriedAll, second) : second
  // still no plan: a part of more than `maxCarried` bases whose ends take no primer is carried half on each neighbour (cut where the junction can be made, carryParts.ts)
  const halves = splitting ? unprimableButSplittable(parts, new Set([...short, ...more]), carryRules) : new Set<string>()
  const third = halves.size ? planWithCarried(parts, new Set([...short, ...more, ...halves]), options, false, halves) : null
  if (third && !('failed' in third)) return carriedAll ? better(carriedAll, third) : third
  if (carriedAll) return carriedAll
  // A circle has no first part (core [10]: the same circle planned or not depending on which part the list started with). With no plan any other way, the short parts at the two ends of the list
  // are one run round the origin and may ride on the part on the other side too: the plan then starts at its first molecule, a rotation of the list's circle.
  const noneSplit: ReadonlySet<string> = new Set()
  const rounds: [Set<string>, ReadonlySet<string>][] = [[preferred, noneSplit], [short, noneSplit], [new Set([...short, ...more]), noneSplit]]
  if (halves.size) rounds.push([new Set([...short, ...more, ...halves]), halves])
  for (const [set, cut] of rounds) {
    if (!set.size || !carriesAtAnEnd(parts, set)) continue
    const round = planWithCarried(parts, set, options, true, cut)
    if (!('failed' in round)) return round
  }
  return explain(parts, rules, first, options.chemistry, third && 'failed' in third ? third : undefined)
}

/**
 * Name what blocks the plan when it is a part: a part too long to ride on a neighbour's primer whose end takes no primer by the lab's
 * rules stops every chemistry, and the planners' own details (one line per enzyme and grouping tried) bury it. The planners' reason and
 * details stay, behind the sentence that says what to change. A part that is too long even to be carried half on each neighbour (more than `maxSplitPart` bp), or whose two halves
 * found no plan (`splitFailure`), is named with the number and gets the way that applies (`fixes`: the failure note offers a button for each): the duplex where it applies, else overlap extension. A part that has chosen overlap extension and has no annealing part at an end is named for that (it needs an outer primer at each end), with no button.
 */
function explain(parts: CloningPart[], rules: CloningRules, failure: PlanFailure, chemistry: Chemistry, splitFailure?: PlanFailure): PlanFailure {
  const blockers: string[] = []
  const fixes: PlanFix[] = []
  for (const p of parts) {
    const len = cleanBases(p.sequence).length
    // a duplex needs no primer; a part made by overlap extension needs its two outer primers, whatever its length
    if (p.madeBy === 'annealed' || (len <= rules.maxCarried && p.madeBy !== 'overlap')) continue
    const o = primerObstacles(p, rules)
    // "no annealing part of 20 to 95 nt passes (fewer than 10 G/C)" -> "fewer than 10 G/C"
    const cause = (r: string) => r.replace(/^no annealing part of \d+ to \d+ nt passes \(/, '').replace(/\)$/, '')
    const ends = [o.forward ? `at its start (${cause(o.forward)})` : '', o.reverse ? `at its end (${cause(o.reverse)})` : ''].filter(Boolean)
    if (!ends.length) continue
    if (p.madeBy) {
      blockers.push(`${p.name} (${len} bp) is made ${MADE_BY_PHRASE[p.madeBy]} and needs an outer primer at each end: no annealing part passes ${ends.join(' or ')}`)
      continue
    }
    const why =
      len <= rules.maxSplitPart
        ? `carrying it half on each neighbour found no plan (limit ${rules.maxCarried} bp on each)${splitFailure ? `: ${splitFailure.reason}` : ''}`
        : `too long to be carried on the primers of its neighbours (limit ${rules.maxSplitPart} bp, ${rules.maxCarried} bp on each; ${len - rules.maxSplitPart} bp over)`
    blockers.push(`${p.name} (${len} bp): no annealing part passes ${ends.join(' or ')}; ${why}`)
    const way = waysToOffer(len, chemistry, rules)
    if (way) fixes.push({ partId: p.id, partName: p.name, length: len, madeBy: way, label: fixLabel(way, p.name) })
  }
  if (blockers.length) return { failed: true, reason: blockers.join('; '), details: [failure.reason, ...failure.details], ...(fixes.length ? { fixes } : {}) }
  // an overhang the user chose that no junction can read: say that first, not as the twelfth line of a list
  const pin = failure.details.find((d) => /chosen overhang/.test(d))
  if (pin) return { failed: true, reason: pin, details: [failure.reason, ...failure.details.filter((d) => d !== pin)] }
  return failure
}
