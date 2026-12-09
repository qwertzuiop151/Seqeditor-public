// The plan of a FAMILY of constructs, made off the render path like the plan of one construct (useCloningPlan.ts) and kept for as long as the job is the same. `job` is the question of every member, the construct
// the window shows first (cloningFamilyJob.ts); null for nothing to ask (a window that is no family, or a family whose other members have nothing to plan). What the hook returns has the shape of what
// `useCloningPlan` returns for a single construct (the plan of the construct on screen, the job it was made for with the `meta` the caller gave, whether a newer plan is on its way), and `family`: the oligos of
// the whole family and the counts. Until the plan of a new job lands, the plan before it stays.
import { useEffect, useState } from 'react'
import { requestFamilyPlan } from './cloningPlanClient'
import type { CloningFamilyJob, FamilyOutcome } from './cloningFamilyJob'
import type { PlannedJob } from './useCloningPlan'
import type { PlanOutcome } from './cloningPlanJob'

export function useFamilyPlan<M>(job: CloningFamilyJob | null, meta: M): { plan: PlanOutcome | null; planned: PlannedJob<M> | null; family: FamilyOutcome | null; pending: boolean } {
  const [done, setDone] = useState<{ outcome: FamilyOutcome; asked: CloningFamilyJob; meta: M } | null>(null)
  // Asked once per job. `meta` is not a dependency on purpose: it belongs to the job it was given with and changes only with it.
  useEffect(() => {
    if (!job) {
      setDone(null)
      return
    }
    return requestFamilyPlan(job, (outcome) => setDone({ outcome, asked: job, meta }))
  }, [job])
  if (!job) return { plan: null, planned: null, family: null, pending: false }
  const planned: PlannedJob<M> | null = done ? { plan: done.outcome.plan, job: done.asked.members[0], meta: done.meta } : null
  return { plan: done?.outcome.plan ?? null, planned, family: done?.outcome ?? null, pending: done?.asked !== job }
}
