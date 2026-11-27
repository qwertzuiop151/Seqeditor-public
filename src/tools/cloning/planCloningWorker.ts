// The planners of Custom cloning, off the main thread (whole-app review stage 2, cc2-04). Planning ten or more parts of AT-rich DNA took seconds, up to the whole
// 30 s budget of a search, and the window did it inside its own render, so every change froze the app for that long. It is asked here instead, through
// cloningPlanClient.ts; the answer is the one planCloning gives (cloningPlanJob.ts runCloningPlanJob), the same function as everywhere else.
import { runCloningPlanJob, type CloningPlanJob, type PlanOutcome } from './cloningPlanJob'

export interface PlanWorkerRequest {
  id: number
  job: CloningPlanJob
}

export interface PlanWorkerReply {
  id: number
  plan: PlanOutcome
}

self.onmessage = (e: MessageEvent<PlanWorkerRequest>) => {
  const { id, job } = e.data
  self.postMessage({ id, plan: runCloningPlanJob(job) } satisfies PlanWorkerReply)
}
