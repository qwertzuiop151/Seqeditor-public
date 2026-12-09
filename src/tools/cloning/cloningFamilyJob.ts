// One planning job of a FAMILY of the Custom cloning window, as plain data (the sibling of cloningPlanJob.ts): the questions of every member, the construct on screen first. The answer is what the window needs of the
// family: the plan of the member on screen (made with the choices of the family where there are any, its new oligos numbered over the whole family), the oligos of the whole family with the members that use
// each, and the counts. Nothing in a job is a function, so it can be sent to a worker and back (planCloningWorker.ts).
import { planFamily } from './familyPlan'
import { applyPrimerNames, primerKey, type PrimerNames } from './primerNames'
import type { PlanOutcome } from './cloningPlanJob'
import type { CloningPlanJob } from './cloningPlanJob'

export interface CloningFamilyJob {
  /** What the planners are asked for each member; the construct the window shows is the FIRST. */
  members: CloningPlanJob[]
  /** The place of each of `members` in the family (the order of the strip): the numbers of the new oligos follow it, so that they do not change with the member that is on screen. Default: the order of `members`. */
  order?: number[]
}

/** One oligo of the family. */
export interface FamilyOutcomeOligo {
  sequence: string
  /** The name it carries in the plan of the member on screen: the lab's name for an oligo of the tables, else "Primer n", numbered over the whole family. */
  name: string
  /** The members (their places in `members`) whose plan uses it. */
  usedBy: number[]
  /** An oligo of the lab's tables that a plan took as it is: not new, not numbered. */
  existing: boolean
}

export interface FamilyOutcome {
  /** The plan of the first member. */
  plan: PlanOutcome
  /** The plan of the first member is the one made with the choices of the family (not the one it has alone). */
  together: boolean
  /** Distinct oligos planned one by one, in the family, and used by every member that has a plan. */
  counts: { alone: number; family: number; sharedByAll: number }
  /** Every distinct oligo of the family: those that every member uses first, then by the first member that uses it. */
  oligos: FamilyOutcomeOligo[]
  /** What the family could not do, member by member. */
  notes: string[]
}

/** The family planned. A planner that throws is no reason for the window to fail: the exception becomes the reason (as in `runCloningPlanJob`). */
export function runCloningFamilyJob(job: CloningFamilyJob): FamilyOutcome {
  try {
    const family = planFamily(job.members.map((m, i) => ({ name: `member ${i + 1}`, parts: m.parts, options: m.options })))
    const rank = (i: number) => job.order?.[i] ?? i
    const first = (usedBy: number[]) => Math.min(...usedBy.map(rank))
    // the name an oligo of the lab's tables has in the plans that took it
    const tableNames = new Map<string, string>()
    for (const m of family.members) if (!('failed' in m.plan)) for (const p of m.plan.primers) if (p.existing) tableNames.set(primerKey(p.sequence), p.name)
    // numbered over the whole family: the oligos every member uses first, then by the first member that uses one (the place in the strip, not the member that is on screen), one number for each distinct sequence
    const ordered = [...family.oligos].sort((a, b) => b.usedBy.length - a.usedBy.length || first(a.usedBy) - first(b.usedBy) || (a.sequence < b.sequence ? -1 : 1))
    let n = 0
    const numbers: PrimerNames = {}
    const oligos = ordered.map((o): FamilyOutcomeOligo => {
      const name = o.existing ? (tableNames.get(primerKey(o.sequence)) ?? o.sequence) : `Primer ${++n}`
      if (!o.existing) numbers[primerKey(o.sequence)] = name
      return { sequence: o.sequence, name, usedBy: o.usedBy, existing: o.existing }
    })
    const plan = family.members[0].plan
    return { plan: 'failed' in plan ? plan : applyPrimerNames(plan, numbers), together: family.members[0].together, counts: family.counts, oligos, notes: family.notes }
  } catch (e) {
    return { plan: { failed: true, reason: `the planner stopped: ${e instanceof Error ? e.message : String(e)}`, details: [] }, together: false, counts: { alone: 0, family: 0, sharedByAll: 0 }, oligos: [], notes: [] }
  }
}
