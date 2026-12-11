// A Gibson plan for an ordered set of parts that close into a circle.
//
// Every junction gets an OVERLAP: a stretch of the native sequence that two neighbouring amplicons share. The whole overlap
// is carried by ONE primer (the lab's rule: two primers pointing the same way over the same sequence are a waste): either
// the last L bases of the left part ride on the 5' tail of the right part's forward primer, or the first L bases of the right
// part ride on the tail of the left part's reverse primer. The overlap is as short as the rules allow:
//   - at least `minOverlapGc` G/C (the lab's rule; length alone does not satisfy it),
//   - at least `minOverlapLen` nt, at most `maxOverlapLen`,
//   - unique in the pool of the reaction (one-pot: the whole finished circle, both strands; staged: only the arc being
//     joined, which can rescue an overlap no length can fix).
// The template-binding part of each primer follows primerDesign.ts. Everything is then simulated (planTubes.ts) and compared
// with the intended construct.
import { circularCopies, isPalindrome, nearCopies, type NearCopy } from './cloningMath'
import { asTpl, forwardAnnealing, reverseAnnealing, type Tpl } from './primerDesign'
import { carryOf, partTpl, prepareParts } from './prepareParts'
import { TUBE_LABELS, arcMolecule, groupingsWithinBudget, moleculeOfSpan } from './groupings'
import { MIN_OVERLAP, buildPlanFromTubes, overlapOnOf, spanIndexEndingAt, type GMolecule, type GPrimer, type GibsonTube, type OverlapChoice, type PlannedTube, type PreparedParts } from './planTubes'
import { betterPlan, isClean } from './planPreference'
import { revComp } from '../../util/dna'
import { DEFAULT_RULES, type CloningPart, type CloningPlan, type CloningRules, type OverlapRefusal, type PlanFailure } from './cloningTypes'
import { circSlice, mod } from '../../util/circular'
import { gcCount, indicesOf } from '../../util/dna'
import { primerTm } from '../../seqview/primerTm'
import { standardMeltingTemperature } from './standardMeltingTemperature'

export interface GibsonOptions {
  rules?: Partial<CloningRules>
  stages?: 'auto' | 'single' | 'two-step'
  /** Stop searching groupings after this many milliseconds and say so (default 30 s). */
  timeBudgetMs?: number
  /**
   * The amplicon whose primer carries the overlap at the junction after molecule k (the switch of the junction; `planCloning.movePins` turns the list's numbering into the numbering of the molecules):
   * 'left' the amplicon before the junction, 'right' the one after it. A junction without an entry is chosen by the plan; an entry that cannot be kept fails the plan and says why.
   */
  overlapOn?: Record<number, 'left' | 'right'>
}

export const linearCopies = (seq: string, q: string): number => indicesOf(seq, q).length + (revComp(q) === q ? 0 : indicesOf(seq, revComp(q)).length)

/** How many times an overlap occurs in the pool of the reaction (1 = unique); `near` lists the sites that match it with a few mismatches. */
type Pool = ((overlap: string) => number) & { near?: (overlap: string, maxMismatches: number) => NearCopy[] }

/** The pool of a one-pot reaction: the finished circle, both strands. */
export const circularPool = (circle: string): Pool => Object.assign((o: string) => circularCopies(circle, o), { near: (o: string, m: number) => nearCopies(circle, true, o, m) })
/**
 * The pool of a staged reaction: the linear molecule being joined, both strands. `startsAt` is where its first base lies in the construct (of `circleLength`
 * bases), so that a near copy is reported where it lies in the construct and not in the arc, as the one-reaction plan of the same parts reports it.
 */
export const linearPool = (seq: string, startsAt = 0, circleLength = 0): Pool =>
  Object.assign((o: string) => linearCopies(seq, o), {
    near: (o: string, m: number) => nearCopies(seq, false, o, m).map((c) => (circleLength ? { ...c, position: (c.position + startsAt) % circleLength } : c)),
  })

/**
 * The shortest valid overlap for one junction, both carriers, or why none. One primer of a junction carries the overlap, the other is plain. `reuse` says where an existing oligo is at hand
 * for a plain primer: `left` the reverse primer of the left molecule (plain when the carrier is the left one, whose last bases ride on the forward primer of the right molecule), `right` the
 * forward primer of the right molecule (plain when the carrier is the right one). Among valid overlaps, one that leaves such an oligo plain wins over a shorter overlap that would force a
 * new primer (issue #250); among equally reusable overlaps, the shortest wins, then the right carrier.
 */
export function chooseOverlap(target: string, left: GMolecule, right: GMolecule, pool: Pool, rules: CloningRules, reuse?: { left?: boolean; right?: boolean }, only?: 'left' | 'right', on?: 'left' | 'right'): OverlapChoice | string {
  const n = target.length
  const J = right.start % n
  const found: OverlapChoice[] = []
  const why: string[] = []
  // `on`: the amplicon the user wants the overlap on (the switch of the junction); the carrier it needs is the one `overlapOnOf` turns it into
  const wanted = on ? overlapOnOf(on) : undefined
  const whyOf: Record<string, string> = {}
  // for the switch of the junction: why the overlap cannot be on an amplicon (keyed by the amplicon, `overlapOnOf` of the carrier)
  const cannotBeOn: Partial<Record<'left' | 'right', OverlapRefusal>> = {}
  // and the sides that can be only as the best possible overlap there, with what it misses
  const weakOn: Partial<Record<'left' | 'right', OverlapRefusal>> = {}
  const weakChoices = new Set<OverlapChoice>()
  for (const carrier of ['left', 'right'] as const) {
    // both carriers are looked at always (the switch of the junction needs to know whether the other side is possible); `only` and `on` choose among them below
    const max = Math.min(rules.maxOverlapLen, carrier === 'left' ? left.length : right.length)
    let best: OverlapChoice | null = null
    for (let L = rules.minOverlapLen; L <= max; L++) {
      const start = carrier === 'left' ? J - L : J
      const seq = circSlice(target, start, L)
      if (gcCount(seq) < rules.minOverlapGc) continue
      // a stretch that is its own reverse complement is counted once by `pool` but anneals with itself (a hairpin of the carrier, a dimer of the two), so it is no unique overlap
      if (pool(seq) !== 1 || isPalindrome(seq)) continue
      best = { carrier, length: L, sequence: seq, start: mod(start, n), gc: gcCount(seq) }
      break
    }
    // The G/C rule stands for an overlap that holds as firmly as the standard one: where no overlap has the G/C, one that melts as high as the standard overlap does (A/T-rich DNA: longer, up to the longest
    // tried) is as good and needs no label.
    if (!best) {
      const tmStandard = standardMeltingTemperature(rules.minOverlapLen, rules.minOverlapGc)
      for (let L = rules.minOverlapLen; L <= max; L++) {
        const start = carrier === 'left' ? J - L : J
        const seq = circSlice(target, start, L)
        const tm = primerTm(seq)
        if (tm === null || tm < tmStandard) continue
        if (pool(seq) !== 1 || isPalindrome(seq)) continue
        best = { carrier, length: L, sequence: seq, start: mod(start, n), gc: gcCount(seq) }
        break
      }
    }
    // The best possible overlap there where none passes the rules (asked for a Gibson, the program proposes the best one possible and never says "not possible" where a best effort exists): the unique
    // one that misses the G/C and length rules least, and where no stretch is unique, the one that occurs the fewest times, each saying what it misses. The pass that accepts misses takes it as the overlap; the first
    // pass only reports it (the switch of the junction offers the side, and a plan with the side chosen is made by the second pass).
    let fallback: OverlapChoice | null = null
    if (!best) {
      let deficit = Infinity
      for (let L = MIN_OVERLAP; L <= max; L++) {
        const start = carrier === 'left' ? J - L : J
        const seq = circSlice(target, start, L)
        if (pool(seq) !== 1) continue
        const gc = gcCount(seq)
        const d = Math.max(0, rules.minOverlapGc - gc) + Math.max(0, rules.minOverlapLen - L)
        if (d >= deficit) continue
        deficit = d
        const notes: string[] = []
        if (gc < rules.minOverlapGc) notes.push(`the overlap carries ${gc} G/C (minimum ${rules.minOverlapGc})`)
        if (L < rules.minOverlapLen) notes.push(`the overlap is ${L} nt (minimum ${rules.minOverlapLen})`)
        fallback = { carrier, length: L, sequence: seq, start: mod(start, n), gc, notes }
      }
      if (!fallback) {
        let copies = Infinity
        let missed = Infinity
        for (let L = MIN_OVERLAP; L <= max; L++) {
          const start = carrier === 'left' ? J - L : J
          const seq = circSlice(target, start, L)
          const c = pool(seq) + (isPalindrome(seq) ? 1 : 0)
          const gc = gcCount(seq)
          const d = Math.max(0, rules.minOverlapGc - gc) + Math.max(0, rules.minOverlapLen - L)
          if (c > copies || (c === copies && d >= missed)) continue
          copies = c
          missed = d
          const notes = [`the overlap occurs ${c} times in the construct: it can anneal at more than one place`]
          if (gc < rules.minOverlapGc) notes.push(`the overlap carries ${gc} G/C (minimum ${rules.minOverlapGc})`)
          if (L < rules.minOverlapLen) notes.push(`the overlap is ${L} nt (minimum ${rules.minOverlapLen})`)
          fallback = { carrier, length: L, sequence: seq, start: mod(start, n), gc, notes }
        }
      }
      if (fallback && rules.allowRuleMisses) best = fallback
    }
    if (best) found.push(best)
    // what the side lacks: no stretch at all (a part shorter than the shortest overlap), a repeat in every stretch (the copies), else the melting temperature of the standard overlap
    const lack: OverlapRefusal = !fallback ? { kind: 'short', upTo: max } : fallback.notes?.some((x) => x.includes('times')) ? { kind: 'unique', upTo: max } : { kind: 'tm', tm: standardMeltingTemperature(rules.minOverlapLen, rules.minOverlapGc), upTo: max }
    if (!best || best === fallback) {
      if (fallback) {
        weakOn[overlapOnOf(carrier)] = lack
        if (best) weakChoices.add(best)
      } else cannotBeOn[overlapOnOf(carrier)] = lack
    }
    if (!best) {
      whyOf[carrier] = `${carrier === 'left' ? 'last bases of ' + left.name : 'first bases of ' + right.name}: ${lack.kind === 'short' ? 'no stretch of ' + MIN_OVERLAP + ' nt' : lack.kind === 'unique' ? 'no unique overlap up to ' + max + ' nt' : 'fewer than ' + rules.minOverlapGc + ' G/C up to ' + max + ' nt'}`
      // `only`: the one carrier that keeps the lab's rule that no two oligos point the same way over the same bases (see designGibsonTube: a part made by overlap extension): the other is no reason to say
      if (!only || carrier === only) why.push(whyOf[carrier])
    }
  }
  // what the lab's rules allow: the carrier `only` names, or both
  const allowed = found.filter((c) => !only || c.carrier === only)
  // the carrier the lab's rule rules out keeps no other reason than the rule itself
  if (only) cannotBeOn[overlapOnOf(only === 'left' ? 'right' : 'left')] = { kind: 'rule' }
  const refusals = { ...(Object.keys(cannotBeOn).length ? { cannotBeOn } : {}), ...(Object.keys(weakOn).length ? { weakOn } : {}) }
  if (!allowed.length) return `no overlap at ${left.name} | ${right.name} (${why.join('; ')})`
  // the sides the rules allow as they are (the weak ones, made by the pass that accepts misses, are in `weakOn`); where none is left, the side that is made
  const strong = allowed.filter((c) => !weakChoices.has(c)).map((c) => overlapOnOf(c.carrier))
  const canBeOnOf = (made: OverlapChoice): ('left' | 'right')[] => (strong.length ? strong : [overlapOnOf(made.carrier)])
  // the amplicon the user chose: the overlap there, or the plan says why it cannot be (a choice is a promise, never silently dropped)
  if (wanted) {
    const chosen = allowed.find((c) => c.carrier === wanted)
    if (chosen) return { ...chosen, canBeOn: canBeOnOf(chosen), ...refusals }
    const who = on === 'left' ? left.name : right.name
    const reason = only && wanted !== only ? `the lab's rule keeps this overlap on the other amplicon (the part made by overlap extension carries it)` : (whyOf[wanted] ?? 'no valid overlap there')
    return `the overlap chosen on the primer of ${who} cannot be made at ${left.name} | ${right.name} (${reason})`
  }
  // a carrier that leaves an existing oligo as the plain primer wins first (the right carrier leaves the forward primer of the right molecule plain, the left carrier the reverse primer
  // of the left one) so the plan reuses what the lab already has instead of ordering a new primer (issue #250); then shortest overlap, then the right carrier (the tail rides on the
  // reverse primer of the left molecule)
  const leavesExisting = (c: OverlapChoice) => ((c.carrier === 'right' ? reuse?.right : reuse?.left) ? 1 : 0)
  allowed.sort((a, b) => leavesExisting(b) - leavesExisting(a) || a.length - b.length || (a.carrier === 'right' ? -1 : 1))
  return { ...allowed[0], canBeOn: canBeOnOf(allowed[0]), ...refusals }
}

const primerOf = (tail: string, a: { annealing: string; annealingGc: number; clampGc: number; tm: number | null; relaxedTo?: number; notes?: string[] }, carried = 0): GPrimer => ({
  sequence: tail + a.annealing,
  tail,
  annealing: a.annealing,
  annealingGc: a.annealingGc,
  clampGc: a.clampGc,
  tm: a.tm,
  relaxedTo: a.relaxedTo,
  notes: a.notes,
  ...(carried ? { carried } : {}),
})

/** The existing oligos that are the plain primer of the two ends of a molecule (CloningPart.plainForward / plainReverse), with the names they carry in the oligo tables. */
export interface PlainOligos {
  forward?: { sequence: string; name?: string }
  reverse?: { sequence: string; name?: string }
}

/** The existing plain primers of part `i` of the prepared parts. */
export function plainOligosOfPart(prepared: PreparedParts, i: number): PlainOligos {
  const p = prepared.parts[i]
  return {
    forward: p.plainForward ? { sequence: p.plainForward, name: p.plainForwardName } : undefined,
    reverse: p.plainReverse ? { sequence: p.plainReverse, name: p.plainReverseName } : undefined,
  }
}

/**
 * The existing plain primers of a molecule's two ends: a part's own, and of an arc those of its first part (forward) and of its last part (reverse), because the arc's PCR is made by
 * the outer primers of those two parts. The parts of a molecule are found by where it starts and ends in the construct.
 */
export function plainOligosOfMolecule(prepared: PreparedParts, m: GMolecule): PlainOligos {
  const n = prepared.target.length
  const first = prepared.spans.findIndex((s) => s.start === m.start)
  const last = prepared.spans.findIndex((s) => (s.start + s.length) % n === (m.start + m.length) % n)
  return { forward: first >= 0 ? plainOligosOfPart(prepared, first).forward : undefined, reverse: last >= 0 ? plainOligosOfPart(prepared, last).reverse : undefined }
}

/** An existing oligo as the plain primer of an end: all of it anneals (it has no tail), and it is measured (G/C, Tm), not judged by the rules of a new primer. */
const existingPrimer = (o: { sequence: string; name?: string }): GPrimer => ({
  sequence: o.sequence,
  tail: '',
  annealing: o.sequence,
  annealingGc: gcCount(o.sequence),
  clampGc: gcCount(o.sequence.slice(-5)),
  tm: primerTm(o.sequence),
  existing: true,
  existingName: o.name,
})

/**
 * The primer pair of one molecule from its tails (an overlap another primer would carry, or '' for a plain end). `carry` is what the
 * molecule's primers carry besides: the short parts in front of and behind its template part, which stand between the overlap and the
 * annealing part (5' to 3' on the forward primer: overlap, carried bases, annealing part; the reverse primer mirrors it). `plain` are the
 * existing oligos that are the plain primers of the molecule's ends: one is the primer of an end that carries nothing (no overlap, no carried
 * part) instead of a new one, since the PCR with it makes exactly the part there.
 */
export function gibsonPrimers(name: string, template: string | Tpl, tailLeft: string, tailRight: string, rules: CloningRules, reasons: string[], carry?: { left: string; right: string }, plain?: PlainOligos): { forward: GPrimer; reverse: GPrimer } | null {
  const t = asTpl(template)
  const lo = t.lo ?? 0
  const hi = t.hi ?? t.length
  const carryLeft = carry?.left ?? ''
  const carryRight = carry?.right ?? ''
  const existingForward = !tailLeft && !carryLeft ? plain?.forward : undefined
  const existingReverse = !tailRight && !carryRight ? plain?.reverse : undefined
  let forward: GPrimer
  if (existingForward) forward = existingPrimer(existingForward)
  else {
    const f = forwardAnnealing(t, lo, tailLeft.length + carryLeft.length, rules)
    if (!f.ok) {
      reasons.push(`${name}, forward primer: ${f.reason}`)
      return null
    }
    forward = primerOf(tailLeft + carryLeft, f.choice, carryLeft.length)
  }
  let reverse: GPrimer
  if (existingReverse) reverse = existingPrimer(existingReverse)
  else {
    const r = reverseAnnealing(t, hi, tailRight.length + carryRight.length, rules)
    if (!r.ok) {
      reasons.push(`${name}, reverse primer: ${r.reason}`)
      return null
    }
    reverse = primerOf(tailRight + revComp(carryRight), r.choice, carryRight.length)
  }
  return { forward, reverse }
}

export function designGibsonTube(
  prepared: PreparedParts,
  stage: 1 | 2,
  label: string,
  molecules: GMolecule[],
  templates: (string | Tpl)[],
  closed: boolean,
  pool: Pool,
  outer: { left: string; right: string }[],
  rules: CloningRules,
  outputId: string | null,
  reasons: string[],
  /** The arcs among the molecules (an earlier reaction made them) are made by Gibson tubes, whose outer primers are the plain primers of their outer parts; false where Type IIS reactions make them (the hybrid plan). */
  arcsAreGibson = true,
  /** The amplicon the user chose to carry the overlap, by the molecule the junction follows (GibsonOptions.overlapOn). */
  overlapOn?: Record<number, 'left' | 'right'>,
): GibsonTube | null {
  const g = molecules.length
  const count = closed ? g : g - 1
  const junctions: OverlapChoice[] = []
  // the existing oligos at the ends of the molecules (an arc's are those of its outer parts): where an overlap can go, the one that leaves one of them plain is preferred
  const isPartMolecule = (m: GMolecule) => prepared.parts.some((p) => p.id === m.id)
  const plain = molecules.map((m) => (isPartMolecule(m) || arcsAreGibson ? plainOligosOfMolecule(prepared, m) : {}))
  // A part made by overlap extension has tiles over its whole length, so the overlap at its end must not be carried by the OTHER molecule's primer (the bases of the part's end would lie under two oligos of
  // one direction, a tile and that primer): it is carried by the part's own outer primer, the reverse primer where the part stands before the junction and the forward primer where it stands behind it.
  const tiled = (m: GMolecule) => prepared.parts.find((p) => p.id === m.id)?.madeBy === 'overlap'
  for (let i = 0; i < count; i++) {
    const [lm, rm] = [molecules[i], molecules[(i + 1) % g]]
    const only = tiled(lm) && !tiled(rm) ? 'right' : tiled(rm) && !tiled(lm) ? 'left' : undefined
    const chosenOn = overlapOn?.[spanIndexEndingAt(prepared, lm.start + lm.length) ?? -1]
    const res = chooseOverlap(prepared.target, lm, rm, pool, rules, { left: !!plain[i].reverse, right: !!plain[(i + 1) % g].forward }, only, chosenOn)
    if (typeof res === 'string') {
      reasons.push(res)
      return null
    }
    // a second site in the pool that matches the overlap with a few mismatches could pair with it: reported, never a reason to stop
    if (pool.near) {
      const near = pool.near(res.sequence, Math.floor(rules.nearCopyMismatch * res.length))
      if (near.length) {
        const best = near[0]
        res.notes = [...(res.notes ?? []), `the pool holds ${near.length} near cop${near.length === 1 ? 'y' : 'ies'} of the overlap (closest: ${best.mismatches} mismatch${best.mismatches === 1 ? '' : 'es'} of ${res.length} nt, position ${best.position + 1}, ${best.strand === 1 ? 'same' : 'opposite'} strand)`]
      }
    }
    junctions.push(res)
  }
  const primers: GibsonTube['primers'] = []
  for (let i = 0; i < g; i++) {
    const jl = closed || i > 0 ? junctions[(i - 1 + count) % count] : null
    const jr = closed || i < g - 1 ? junctions[i % count] : null
    const tailF = jl ? (jl.carrier === 'left' ? jl.sequence : '') : (outer[i]?.left ?? '')
    const tailR = jr ? (jr.carrier === 'right' ? revComp(jr.sequence) : '') : (outer[i]?.right ?? '')
    // only a part is amplified here with the oligos of its own ends; an arc is made by an earlier reaction, whose outer primers are those of its first and last part
    const pair = gibsonPrimers(molecules[i].name, templates[i], tailF, tailR, rules, reasons, carryOf(prepared, molecules[i].id), isPartMolecule(molecules[i]) ? plain[i] : undefined)
    if (!pair) return null
    primers.push(pair)
  }
  return { kind: 'gibson', stage, label, closed, molecules, templates, junctions, primers, outputId }
}

/** The tails the arcs of a closing Gibson tube need on their outer ends: the overlap each junction's carrier primer brings. */
export function outerTailsOf(finalTube: GibsonTube): { left: string; right: string }[] {
  const g = finalTube.molecules.length
  return finalTube.molecules.map((_, ai) => {
    const jPrev = finalTube.junctions[(ai - 1 + g) % g]
    const jNext = finalTube.junctions[ai]
    return { left: jPrev.carrier === 'left' ? jPrev.sequence : '', right: jNext.carrier === 'right' ? revComp(jNext.sequence) : '' }
  })
}

export function planGibson(input: CloningPart[], options: GibsonOptions = {}): CloningPlan | PlanFailure {
  const prepared = prepareParts(input)
  if ('failed' in prepared) return prepared
  const rules: CloningRules = { ...DEFAULT_RULES, ...(options.rules ?? {}) }
  const reasons: string[] = []
  const stages = options.stages ?? 'auto'
  const { spans, parts, target } = prepared
  // a plan the simulation reproduces but flags something unintended in is kept while a clean one is looked for
  let fallback: CloningPlan | null = null

  if (stages !== 'two-step') {
    const molecules = spans.map(moleculeOfSpan)
    const tube = designGibsonTube(prepared, 1, 'Tube A', molecules, parts.map((_, i) => partTpl(prepared, i)), true, circularPool(target), [], rules, null, reasons, true, options.overlapOn)
    if (tube) {
      const plan = buildPlanFromTubes(prepared, [tube], [], [])
      if (stages === 'single' || isClean(plan)) return plan
      if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
      reasons.push(`one reaction: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
    }
  }

  // why one reaction was not taken (only where the steps are on Automatic: with 'two-step' chosen nothing was tried): the window says it beside the steps
  const whyNotOneReaction = stages === 'auto' ? (reasons.length ? [...new Set(reasons)].slice(0, 6) : ['one reaction with all parts together could not be designed']) : []
  const withWhy = (plan: CloningPlan): CloningPlan => (whyNotOneReaction.length ? { ...plan, twoStepsBecause: whyNotOneReaction } : plan)
  if (stages !== 'single') {
    const deadline = Date.now() + (options.timeBudgetMs ?? 30000)
    for (const arcs of groupingsWithinBudget(parts.length, deadline, reasons)) {
      const tubes: PlannedTube[] = []
      const arcMolecules: GMolecule[] = arcs.map((arc, ai) => arcMolecule(spans, arc, ai + 1))
      const arcSeqs = arcs.map((arc) => arc.map((i) => parts[i].sequence).join(''))
      // the reaction that closes the circle first: its overlaps ride on the outer primers of the arcs
      const arcTemplates: (string | Tpl)[] = arcs.map((arc, ai) => (arc.length === 1 ? partTpl(prepared, arc[0]) : arcSeqs[ai]))
      const finalTube = designGibsonTube(prepared, 2, 'Tube C', arcMolecules, arcTemplates, true, circularPool(target), [], rules, null, reasons, true, options.overlapOn)
      if (!finalTube) continue
      const outer = outerTailsOf(finalTube)
      let ok = true
      let label = 0
      for (const [ai, arc] of arcs.entries()) {
        if (arc.length === 1) {
          // a single part is amplified by the final reaction's own primers, which carry the overlaps
          const pair = gibsonPrimers(spans[arc[0]].name, partTpl(prepared, arc[0]), outer[ai].left, outer[ai].right, rules, reasons, carryOf(prepared, spans[arc[0]].id), plainOligosOfPart(prepared, arc[0]))
          if (!pair) {
            ok = false
            break
          }
          finalTube.primers[ai] = pair
          continue
        }
        const arcSeq = arcSeqs[ai]
        const tube = designGibsonTube(
          prepared,
          1,
          `Tube ${TUBE_LABELS[label++]}`,
          arc.map((i) => moleculeOfSpan(spans[i])),
          arc.map((i) => partTpl(prepared, i)),
          false,
          linearPool(arcSeq, arcMolecules[ai].start, target.length),
          arc.map((_, k) => ({ left: k === 0 ? outer[ai].left : '', right: k === arc.length - 1 ? outer[ai].right : '' })),
          rules,
          arcMolecules[ai].id,
          reasons,
          true,
          options.overlapOn,
        )
        if (!tube) {
          ok = false
          break
        }
        tubes.push(tube)
      }
      if (!ok) continue
      finalTube.label = `Tube ${TUBE_LABELS[label]}`
      tubes.push(finalTube)
      const plan = withWhy(buildPlanFromTubes(prepared, tubes, [], []))
      if (isClean(plan)) return plan
      if (plan.verification.circleEqualsTarget) fallback = betterPlan(fallback, plan)
      reasons.push(`arcs ${arcs.map((a) => `(${a.map((i) => spans[i].name).join(' + ')})`).join(' | ')}: ${plan.verification.circleEqualsTarget ? 'the simulation finds something unintended' : 'the simulation does not reproduce the construct'} (${plan.verification.problems.join('; ')})`)
    }
  }
  if (fallback) return fallback
  return { failed: true, reason: 'no Gibson plan reproduces the construct', details: [...new Set(reasons)].slice(0, 12) }
}
