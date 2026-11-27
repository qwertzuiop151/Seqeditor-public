// The plan of a job of the Custom cloning window, made OFF the render path and kept for as long as the job is the same (whole-app review stage 2, cc2-04).
//
// The window used to call planCloning inside a useMemo of its own body: whatever the planner needed, the whole renderer waited for (13 s for ten AT-rich parts, the
// 30 s budget of a search for twelve), after every rename, move, choice or change of method. Now the job is handed to cloningPlanClient.ts in an effect, only when
// it is a NEW job (the same job object, however often the window is drawn, is asked once), and the plan arrives later. Until it does the plan that was made
// before stays where it is: it is returned with the job and the `meta` it was made from, so that what the window shows of it (its parts, its input) is one
// consistent set. The window is drawn at once, in every case.
import { useEffect, useState } from 'react'
import { requestCloningPlan } from './cloningPlanClient'
import type { CloningPlanJob, PlanOutcome } from './cloningPlanJob'

export interface PlannedJob<M> {
  plan: PlanOutcome
  /** The job the plan was made for. */
  job: CloningPlanJob
  /** What the caller said about that job when it asked (the parts of the window at that moment). */
  meta: M
}

/**
 * `job`: what to plan, null for nothing to plan (no plan then, at once). `meta` is kept beside the job it is given with and handed back with its plan.
 * Returns the newest plan that is done, and whether it is the plan of `job` (`pending` is true while a newer plan is on its way).
 */
export function useCloningPlan<M>(job: CloningPlanJob | null, meta: M): { plan: PlanOutcome | null; planned: PlannedJob<M> | null; pending: boolean } {
  const [planned, setPlanned] = useState<PlannedJob<M> | null>(null)
  // Asked once per job. `meta` is not a dependency on purpose: it belongs to the job it was given with and changes only with it.
  useEffect(() => {
    if (!job) {
      setPlanned(null)
      return
    }
    return requestCloningPlan(job, (plan) => setPlanned({ plan, job, meta }))
  }, [job])
  if (!job) return { plan: null, planned: null, pending: false }
  return { plan: planned?.plan ?? null, planned, pending: planned?.job !== job }
}
