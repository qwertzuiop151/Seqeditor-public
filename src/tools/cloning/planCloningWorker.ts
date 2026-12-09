// The planners of Custom cloning, off the main thread (whole-app review stage 2, cc2-04). Planning ten or more parts of AT-rich DNA took seconds, up to the whole
// 30 s budget of a search, and the window did it inside its own render, so every change froze the app for that long. It is asked here instead, through
// cloningPlanClient.ts; the answer is the one planCloning gives (cloningPlanJob.ts runCloningPlanJob), the same function as everywhere else. A FAMILY of constructs (cloningFamilyJob.ts) is asked the same way:
// its request carries `family` instead of `job`, and its reply `family` instead of `plan`.
import { runCloningPlanJob, type CloningPlanJob, type PlanOutcome } from './cloningPlanJob'
import { runCloningFamilyJob, type CloningFamilyJob, type FamilyOutcome } from './cloningFamilyJob'

export interface PlanWorkerRequest {
  id: number
  job: CloningPlanJob
}

export interface PlanWorkerReply {
  id: number
  plan: PlanOutcome
}

export interface FamilyWorkerRequest {
  id: number
  family: CloningFamilyJob
}

export interface FamilyWorkerReply {
  id: number
  family: FamilyOutcome
}

self.onmessage = (e: MessageEvent<PlanWorkerRequest | FamilyWorkerRequest>) => {
  const request = e.data
  if ('family' in request) self.postMessage({ id: request.id, family: runCloningFamilyJob(request.family) } satisfies FamilyWorkerReply)
  else self.postMessage({ id: request.id, plan: runCloningPlanJob(request.job) } satisfies PlanWorkerReply)
}
