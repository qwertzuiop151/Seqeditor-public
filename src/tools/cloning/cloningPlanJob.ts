// One planning job of the Custom cloning window, as plain data: what planCloning is asked and what comes back, the same in the window, in the worker that
// runs it off the main thread (planCloningWorker.ts) and in the fallback that runs it in a later task where there is no worker. Nothing in a job is a function,
// so it can be sent to a worker and back.
import { planCloning, type PlanOptions } from './planCloning'
import type { CloningPart, CloningPlan, PlanFailure } from './cloningTypes'

export interface CloningPlanJob {
  parts: CloningPart[]
  options: PlanOptions
}

/** A plan, or the reason there is none. */
export type PlanOutcome = CloningPlan | PlanFailure

/**
 * The plan of a job. A planner that throws is no reason for the window to fail: the exception becomes the reason ("the planner stopped"), as the window
 * has always said it.
 */
export function runCloningPlanJob(job: CloningPlanJob): PlanOutcome {
  try {
    return planCloning(job.parts, job.options)
  } catch (e) {
    return { failed: true, reason: `the planner stopped: ${e instanceof Error ? e.message : String(e)}`, details: [] }
  }
}
