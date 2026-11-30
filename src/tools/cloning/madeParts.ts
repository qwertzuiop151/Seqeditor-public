// The parts of a plan that are made from oligos instead of by PCR on a template of their own, as the planner finishes them: a chosen way that does not apply is refused with its reason, and an
// overlap-extension part gets its tiles after the plan is made (the planners design its outer primers as they design the primers of any part; `overlapExtension.ts` places the tiles
// between them, and the simulation of the assembly says whether the part forms). An annealed duplex is made INSIDE the Type IIS planner (its overhangs are the windows the planner chose),
// so this file only refuses it where it cannot be made. Pure.
import { cleanBases, gcCount, revComp } from '../../util/dna'
import { mod } from '../../util/circular'
import { primersOfAmplicon } from './ampliconPrimers'
import { designTiles, forwardPairing, regionOf, reversePairing, simulateOverlapExtension } from './overlapExtension'
import { CLAMP_WINDOW, MADE_BY_PHRASE, waysToMake } from './shortParts'
import type { Chemistry } from './planCloning'
import type { CloningPart, CloningPlan, CloningRules, DesignedPrimer, MadePart, PlanFailure } from './cloningTypes'

/** What stops a part that a way is chosen for: the way does not apply to its length or to the method. Null where every chosen way applies. */
export function refusedWay(parts: readonly CloningPart[], chemistry: Chemistry, rules: CloningRules): PlanFailure | null {
  for (const p of parts) {
    if (!p.madeBy) continue
    const ways = waysToMake(cleanBases(p.sequence).length, chemistry, rules)
    const applies = ways[p.madeBy]
    if (!applies.ok) return { failed: true, reason: `${p.name} cannot be made ${MADE_BY_PHRASE[p.madeBy]}: ${applies.reason}`, details: [] }
  }
  return null
}

/**
 * The stretch of the part (`[from, to)`) that its tiles may lie over. Where a Type IIS junction reads its overhang window inside the part, the primer of the neighbour that carries the window pairs
 * with the part over the window and over the bases between it and the end of the part (a primer carries the native bases of its junction), so the tiles keep clear of those bases: a tile over them
 * would point the same way over the same bases as that primer. A junction that is no overhang (a Gibson overlap is carried by the outer primer of the part itself), or whose window lies in the
 * neighbour, takes nothing from the part.
 */
export function clearOf(plan: Pick<CloningPlan, 'target' | 'junctions'>, listIndex: number, count: number, start: number, length: number): { from: number; to: number } {
  const n = plan.target.length
  // the signed distance round the circle, so that a window in the left neighbour is a negative place on the part
  const place = (at: number): number => (mod(at - start, n) > n / 2 ? mod(at - start, n) - n : mod(at - start, n))
  const left = plan.junctions.find((j) => j.afterPart === mod(listIndex - 1, count))
  const right = plan.junctions.find((j) => j.afterPart === listIndex)
  const from = left?.kind === 'overhang' ? Math.max(0, Math.min(length, place(left.start) + left.sequence.length)) : 0
  const to = right?.kind === 'overhang' ? Math.max(from, Math.min(length, place(right.start))) : length
  return { from, to }
}

const NUMBERED = /^Primer (\d+)$/

/** The numbers of the planners' own names ("Primer 7") that a plan has used, to go on from. */
const highestNumber = (primers: readonly DesignedPrimer[]): number => primers.reduce((hi, p) => Math.max(hi, Number(NUMBERED.exec(p.name)?.[1] ?? 0)), 0)

/**
 * The plan with the tiles of every overlap-extension part. The tiles are oligos of the plan (entries of `primers`, numbered on from the planners' own, so every consumer of the oligo list sees
 * them: numbering, the oligo tables, the saved window), listed in `made` by index. A part that cannot be tiled is a BLOCKER with the number it fails; the assembly is simulated and a part that does
 * not form (or forms something else too) is a problem of the plan.
 */
export function withOverlapExtension(plan: CloningPlan, parts: readonly CloningPart[], rules: CloningRules): CloningPlan | PlanFailure {
  const chosen = parts.filter((p) => p.madeBy === 'overlap')
  if (!chosen.length) return plan
  const primers = [...plan.primers]
  const made: MadePart[] = [...(plan.made ?? [])]
  const stages = plan.stages.map((s) => ({ ...s, reactions: [...s.reactions] }))
  const problems = [...plan.verification.problems]
  const warnings = [...plan.warnings]
  let counter = highestNumber(primers)
  for (const part of chosen) {
    const span = plan.parts.find((s) => s.members?.some((m) => m.id === part.id && !m.carried))
    const amplicon = span && plan.amplicons.find((a) => a.moleculeId === span.id)
    if (!span || !amplicon) return { failed: true, reason: `${part.name}: no PCR makes it in this plan, so overlap extension has no outer primers`, details: [] }
    const ends = primersOfAmplicon(plan, amplicon)
    if (!ends.forward || !ends.reverse) return { failed: true, reason: `${part.name}: the outer primers of its PCR are not in the plan`, details: [] }
    const bases = cleanBases(part.sequence)
    const forward = forwardPairing(bases, ends.forward.sequence, ends.forward.annealing)
    const reverse = reversePairing(bases, ends.reverse.sequence, ends.reverse.annealing)
    if (!forward || !reverse) return { failed: true, reason: `${part.name}: an outer primer pairs with the part more than once, so the tiles cannot be placed between them`, details: [] }
    const clear = clearOf(plan, parts.indexOf(part), parts.length, span.start, bases.length)
    const input = { part: bases, target: plan.target, forward: { sequence: ends.forward.sequence, pairing: forward }, reverse: { sequence: ends.reverse.sequence, pairing: reverse }, clear }
    // The clamp of the first and the last tile lies inside the footprint of an outer primer, a few bases that the part itself fixes: where no tiling keeps it, the best tiling is taken and the miss is
    // labelled on the tile (the lab's G/C rules choose between candidates, they do not condemn a design). A blocker of the second try is one that the clamp is not the reason for.
    let designed = designTiles({ ...input, rules })
    if (!designed.ok && !rules.allowRuleMisses) designed = designTiles({ ...input, rules: { ...rules, allowRuleMisses: true } })
    if (!designed.ok) return { failed: true, reason: `${part.name}: overlap extension is not possible: ${designed.blocker}`, details: designed.details }
    const { design } = designed
    const names: string[] = []
    const indices: number[] = []
    for (const tile of design.tiles) {
      const name = `Primer ${++counter}`
      names.push(name)
      indices.push(primers.length)
      primers.push({
        name,
        sequence: tile.sequence,
        direction: tile.strand === 1 ? 'forward' : 'reverse',
        tail: '',
        annealing: tile.sequence,
        template: part.name,
        stage: amplicon.stage,
        purpose: `${part.name}, tile ${tile.index} of ${design.tiles.length}, ${tile.strand === 1 ? 'top' : 'bottom'} strand (overlap extension)`,
        annealingGc: gcCount(tile.sequence),
        clampGc: gcCount(tile.sequence.slice(-CLAMP_WINDOW)),
        tm: null,
        madeFor: 'overlap',
        ...(design.notes.some((n) => n.startsWith(`tile ${tile.index}:`)) ? { warning: design.notes.filter((n) => n.startsWith(`tile ${tile.index}:`)).map((n) => n.replace(/^tile \d+: /, '')).join('; ') } : {}),
      })
    }
    made.push({ id: part.id, name: part.name, mode: 'overlap', oligos: indices })
    // the verdict of the simulation: the tiles and the two outer primers (their pairing with the part) make the region on both strands, and nothing that is not a stretch of it
    const { region, forwardEnd, reverseStart } = regionOf(bases, forward, reverse)
    const pool = [{ sequence: region.slice(0, forwardEnd) }, { sequence: revComp(region.slice(reverseStart)) }, ...design.tiles.map((t) => ({ sequence: t.sequence }))]
    const sim = simulateOverlapExtension(pool, region, rules.tileOverlap)
    if (!sim.fullLength) problems.push(`${part.name}: the oligos of the overlap extension do not assemble the part (${sim.strands} strands formed, the full length on both strands is not among them)`)
    if (sim.strangers.length) problems.push(`${part.name}: the overlap extension also makes ${sim.strangers.length} strand${sim.strangers.length === 1 ? '' : 's'} that ${sim.strangers.length === 1 ? 'is' : 'are'} no stretch of the part`)
    // The steps (the lab's protocol, 30.11.2026): the overlap extension IS the PCR. All the oligos go into one PCR, the tiles diluted 1:100 and the two outer primers at working concentration, and the product
    // of that PCR is the part itself: no step of its own that assembles the tiles, and no second amplification. So the part is named once, in the PCR line of its tube, with the tiles beside its two primers.
    const entry = `${part.name}: ${amplicon.primers[0]} + ${amplicon.primers[1]}`
    const longer = `${entry} at working concentration with ${names.join(' + ')} diluted 1:100 (overlap extension)`
    let written = false
    for (const s of stages) {
      for (const r of s.reactions) {
        if (written || !/: PCR$/.test(r.name)) continue
        const entries = r.text.split('; ')
        const at = entries.indexOf(entry)
        if (at < 0) continue
        entries[at] = longer
        r.text = entries.join('; ')
        written = true
      }
    }
    // where the PCR line of the tube does not hold the part (it always does for a plan the planners made), the steps still say it, in a line of its own: nothing the plan does is left out of them
    if (!written) stages.find((s) => s.stage === amplicon.stage)?.reactions.unshift({ name: `${part.name}: overlap extension PCR`, text: longer })
    for (const p of primers.slice(indices[0])) if (p.sequence.length > 100) warnings.push(`${p.name} is ${p.sequence.length} nt (over 100)`)
    for (const p of primers.slice(indices[0])) if (p.warning) warnings.push(`${p.name}: ${p.warning}`)
  }
  return { ...plan, primers, made, stages, warnings, verification: { ...plan.verification, problems } }
}
