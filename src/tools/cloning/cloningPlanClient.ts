// Asks the planners of Custom cloning for a plan WITHOUT making the page wait for it (whole-app review stage 2, cc2-04): the job goes to a web worker
// (planCloningWorker.ts) and the answer comes back to the caller later. The window used to plan inside its own render, so planning ten AT-rich parts froze the
// whole app for 13 s, and twelve for the 30 s budget of the search.
//
// ONE job runs at a time and the NEWEST wins. The planner cannot be interrupted from outside, so a job that is still running when a newer one is asked for (or
// when its window no longer wants it) is stopped by stopping its worker; the next job gets a new one. A job that has finished is never in the way. Where there
// is no worker (a test, a runtime without module workers, a worker that failed once) the job is run in a LATER TASK of the page, still not inside a render.
import { recordHandledError } from '../../io/errorLog'
import { runCloningPlanJob, type CloningPlanJob, type PlanOutcome } from './cloningPlanJob'
import type { PlanWorkerReply, PlanWorkerRequest } from './planCloningWorker'

let worker: Worker | null = null
/**
 * Set by the first failure of the worker, as in enzymes/universeCutsites.ts: `new Worker` does not throw for a module that cannot load, and a worker that
 * failed once fails again on every try. From then on every job runs in a later task of the page, which is slower for the page and nothing else.
 */
let workerFailed = false
let nextId = 1
interface Asked {
  id: number
  job: CloningPlanJob
  done: (plan: PlanOutcome) => void
  /** Set once the page itself is to run the job in a later task (no worker, or the worker failed); null while the worker has it. */
  timer: ReturnType<typeof setTimeout> | null
}
/** The one job that was asked for and has not been delivered, if any: the worker is working on it, or the page is about to. */
let current: Asked | null = null

function runInThisPage(asked: Asked) {
  // (a job that is given up first never gets here: giveUp clears this timer)
  asked.timer = setTimeout(() => {
    current = null
    asked.done(runCloningPlanJob(asked.job))
  }, 0)
}

function getWorker(): Worker | null {
  if (worker) return worker
  if (workerFailed) return null
  let made: Worker
  try {
    made = new Worker(new URL('./planCloningWorker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    workerFailed = true // nowhere to make one here: not tried again for every job
    recordHandledError(`planning worker could not be created: ${(e as Error)?.message || String(e)}; planning on the page`)
    return null
  }
  worker = made
  let answered = false
  made.onmessage = (e: MessageEvent<PlanWorkerReply>) => {
    // the reply of a job that was given up has no one waiting (and a stopped worker sends none)
    if (worker !== made || !current || current.timer !== null || current.id !== e.data.id) return
    answered = true
    const { done } = current
    current = null
    done(e.data.plan)
  }
  // The thread dying (an `error` EVENT, nothing was thrown here) or a reply this page cannot read: the job that was on it is done on the page instead, as long as it is
  // still wanted, and what the event carried is recorded (io/errorLog), as for the digest and alignment workers: slow is better than no answer, and silence is no account.
  const lost = (why: string, where?: string) => {
    if (worker !== made) return
    worker = null
    workerFailed = true
    made.terminate()
    recordHandledError(`planning worker ${why}${current ? ` · ${current.job.parts.length} parts` : ''}; planning on the page`, { where })
    if (current && current.timer === null) runInThisPage(current)
  }
  made.onerror = (e) =>
    lost(`died ${answered ? 'after it had answered before' : 'before it answered anything (script never loaded)'}: ${e?.message || 'no message'}`, e?.filename ? `${e.filename}:${e.lineno}` : undefined)
  made.onmessageerror = () => lost('sent a message this page could not read')
  return made
}

/** Stop the job that was asked for last and is not delivered yet, if any: with its worker, or before the page runs it. */
function giveUp() {
  if (!current) return
  const { timer } = current
  current = null
  if (timer !== null) {
    clearTimeout(timer)
    return
  }
  worker?.terminate()
  worker = null
}

/**
 * Plan `job`; `done` is called once with the outcome, later, unless the job is given up first: by the returned function, or because a newer job was asked for
 * (one job at a time, whoever asks and whether or not the older one is given up by its caller).
 */
export function requestCloningPlan(job: CloningPlanJob, done: (plan: PlanOutcome) => void): () => void {
  giveUp()
  const asked: Asked = { id: nextId++, job, done, timer: null }
  current = asked
  const w = getWorker()
  if (w) w.postMessage({ id: asked.id, job } satisfies PlanWorkerRequest)
  else runInThisPage(asked)
  return () => {
    if (current === asked) giveUp()
  }
}

/** Test hook: back to the state of a page that has not planned anything yet. */
export function resetCloningPlanClient() {
  if (current?.timer) clearTimeout(current.timer)
  current = null
  worker?.terminate()
  worker = null
  workerFailed = false
  nextId = 1
}
