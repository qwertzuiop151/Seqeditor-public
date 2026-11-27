// Planning off the page (whole-app review stage 2, cc2-04): a job goes to a web worker and its plan comes back later; one job runs at a time and the newest wins. The web
// worker is replaced by one that answers when the test says so, with what the real worker answers (runCloningPlanJob, the function it calls); what is counted is the number
// of jobs and of workers, not time.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestCloningPlan, resetCloningPlanClient } from './cloningPlanClient'
import { runCloningPlanJob, type CloningPlanJob, type PlanOutcome } from './cloningPlanJob'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

vi.mock('../../io/errorLog', () => ({ recordHandledError: vi.fn() }))
const { recordHandledError } = await import('../../io/errorLog')

interface Request {
  id: number
  job: CloningPlanJob
}
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e?: { message?: string; filename?: string; lineno?: number }) => void) | null = null
  onmessageerror: (() => void) | null = null
  posted: Request[] = []
  terminated = false
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(req: Request) {
    this.posted.push(req)
  }
  terminate() {
    this.terminated = true
  }
  /** What the real worker sends back for the request at `index`. */
  answer(index = this.posted.length - 1) {
    const req = this.posted[index]
    this.onmessage?.({ data: { id: req.id, plan: runCloningPlanJob(req.job) } })
  }
}

const jobOf = (seed: number): CloningPlanJob => ({
  parts: [0, 1, 2].map((i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(500, seed + i, ALL_SITES) })),
  options: { chemistry: 'gibson', gibson: {} },
})
const later = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  FakeWorker.all = []
  vi.mocked(recordHandledError).mockClear()
  vi.stubGlobal('Worker', FakeWorker)
  resetCloningPlanClient()
})
afterEach(() => {
  resetCloningPlanClient()
  vi.unstubAllGlobals()
})

describe('a job asked for', () => {
  it('goes to one worker, and its plan is handed back once, when the worker has made it', () => {
    const done = vi.fn()
    requestCloningPlan(jobOf(1), done)
    expect(FakeWorker.all).toHaveLength(1)
    expect(FakeWorker.all[0].posted).toHaveLength(1)
    expect(done).not.toHaveBeenCalled() // nothing is waited for
    FakeWorker.all[0].answer()
    expect(done).toHaveBeenCalledTimes(1)
    const plan = done.mock.calls[0][0] as PlanOutcome
    expect(isFailure(plan)).toBe(false)
    expect(plan).toEqual(runCloningPlanJob(jobOf(1))) // the plan the planner gives, not another
    FakeWorker.all[0].answer() // a second reply of the same request is nobody's
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('takes a reply only for the request it answers: a copy of an earlier answer is not the plan of the job that runs now', () => {
    requestCloningPlan(jobOf(1), vi.fn())
    FakeWorker.all[0].answer()
    const second = vi.fn()
    requestCloningPlan(jobOf(2), second)
    FakeWorker.all[0].answer(0) // the answer to the first request, once more
    expect(second).not.toHaveBeenCalled()
    FakeWorker.all[0].answer(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(second.mock.calls[0][0]).toEqual(runCloningPlanJob(jobOf(2)))
  })

  it('does not cost the next job its worker when it has finished', () => {
    requestCloningPlan(jobOf(1), vi.fn())
    FakeWorker.all[0].answer()
    const second = vi.fn()
    requestCloningPlan(jobOf(2), second)
    expect(FakeWorker.all).toHaveLength(1)
    expect(FakeWorker.all[0].terminated).toBe(false)
    expect(FakeWorker.all[0].posted).toHaveLength(2)
    FakeWorker.all[0].answer()
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('a job asked for while another is still running', () => {
  it('stops the running one with its worker: its plan never arrives, the newer job has a worker of its own', () => {
    const first = vi.fn()
    const second = vi.fn()
    requestCloningPlan(jobOf(1), first)
    requestCloningPlan(jobOf(2), second)
    expect(FakeWorker.all).toHaveLength(2)
    expect(FakeWorker.all[0].terminated).toBe(true)
    expect(FakeWorker.all[1].terminated).toBe(false)
    // even a reply that was already on its way is not taken for the newer job's
    FakeWorker.all[0].answer()
    expect(first).not.toHaveBeenCalled()
    expect(second).not.toHaveBeenCalled()
    FakeWorker.all[1].answer()
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('is stopped by the caller as well: nothing arrives, and the worker is gone', () => {
    const done = vi.fn()
    const cancel = requestCloningPlan(jobOf(1), done)
    cancel()
    expect(FakeWorker.all[0].terminated).toBe(true)
    FakeWorker.all[0].answer()
    expect(done).not.toHaveBeenCalled()
  })

  it('leaves a worker alone that has already answered when the caller gives up the job afterwards', () => {
    const cancel = requestCloningPlan(jobOf(1), vi.fn())
    FakeWorker.all[0].answer()
    cancel()
    expect(FakeWorker.all[0].terminated).toBe(false)
  })
})

describe('where there is no worker', () => {
  it('runs the job in a later task, once, and not inside the call (the caller may be a render)', async () => {
    vi.stubGlobal('Worker', undefined)
    const done = vi.fn()
    requestCloningPlan(jobOf(1), done)
    expect(done).not.toHaveBeenCalled()
    await later()
    expect(done).toHaveBeenCalledTimes(1)
    expect(done.mock.calls[0][0]).toEqual(runCloningPlanJob(jobOf(1)))
  })

  it('does not run a job at all that was given up before its turn', async () => {
    vi.stubGlobal('Worker', undefined)
    const done = vi.fn()
    requestCloningPlan(jobOf(1), done)()
    await later()
    expect(done).not.toHaveBeenCalled()
  })

  it('records that no worker could be made once, not for every job after it', async () => {
    vi.stubGlobal('Worker', undefined)
    requestCloningPlan(jobOf(1), vi.fn())
    requestCloningPlan(jobOf(2), vi.fn())
    await later()
    expect(recordHandledError).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recordHandledError).mock.calls[0][0]).toContain('planning worker could not be created')
  })

  it('runs only the newest of two jobs asked for one after the other, also when the caller did not give up the older one', async () => {
    vi.stubGlobal('Worker', undefined)
    const first = vi.fn()
    const second = vi.fn()
    requestCloningPlan(jobOf(1), first)
    requestCloningPlan(jobOf(2), second)
    await later()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(second.mock.calls[0][0]).toEqual(runCloningPlanJob(jobOf(2)))
  })
})

describe('a worker that fails', () => {
  it('has its job done in a later task of the page, and is not made again for the jobs after it', async () => {
    const first = vi.fn()
    requestCloningPlan(jobOf(1), first)
    FakeWorker.all[0].onerror?.()
    expect(first).not.toHaveBeenCalled()
    await later()
    expect(first).toHaveBeenCalledTimes(1)
    const second = vi.fn()
    requestCloningPlan(jobOf(2), second)
    await later()
    expect(FakeWorker.all).toHaveLength(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('is recorded with what the event carried, and the worker is gone: whether it ever answered, its message, the place, the size of the job', async () => {
    requestCloningPlan(jobOf(1), vi.fn())
    FakeWorker.all[0].onerror?.({ message: 'boom', filename: 'planCloningWorker.js', lineno: 3 })
    expect(FakeWorker.all[0].terminated).toBe(true)
    expect(recordHandledError).toHaveBeenCalledTimes(1)
    const [message, detail] = vi.mocked(recordHandledError).mock.calls[0]
    expect(message).toContain('planning worker died before it answered anything')
    expect(message).toContain('boom')
    expect(message).toContain('3 parts')
    expect(detail).toEqual({ where: 'planCloningWorker.js:3' })
    await later()
    // one that had answered before says so
    resetCloningPlanClient()
    vi.mocked(recordHandledError).mockClear()
    FakeWorker.all = []
    requestCloningPlan(jobOf(2), vi.fn())
    FakeWorker.all[0].answer()
    requestCloningPlan(jobOf(3), vi.fn())
    FakeWorker.all[0].onerror?.({ message: 'later' })
    expect(vi.mocked(recordHandledError).mock.calls[0][0]).toContain('died after it had answered before')
  })

  it('is a lost worker as well when the page cannot read what it sent: recorded, and the job is done in the page', async () => {
    const done = vi.fn()
    requestCloningPlan(jobOf(1), done)
    FakeWorker.all[0].onmessageerror?.()
    expect(vi.mocked(recordHandledError).mock.calls[0][0]).toContain('planning worker sent a message this page could not read')
    await later()
    expect(done).toHaveBeenCalledTimes(1)
    expect(done.mock.calls[0][0]).toEqual(runCloningPlanJob(jobOf(1)))
  })

  it('does not hand over a job that was given up after the worker failed and before the page ran it', async () => {
    const done = vi.fn()
    const cancel = requestCloningPlan(jobOf(1), done)
    FakeWorker.all[0].onerror?.()
    cancel()
    await later()
    expect(done).not.toHaveBeenCalled()
  })

  it('has only the newest job done in the page when the older one was lost with the worker and its caller did not give it up', async () => {
    const first = vi.fn()
    const second = vi.fn()
    requestCloningPlan(jobOf(1), first)
    FakeWorker.all[0].onerror?.()
    requestCloningPlan(jobOf(2), second)
    await later()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(second.mock.calls[0][0]).toEqual(runCloningPlanJob(jobOf(2)))
  })
})

describe('a planner that throws', () => {
  it('is a plan that says so, never an exception that reaches the page', () => {
    const outcome = runCloningPlanJob({ parts: null as never, options: { chemistry: 'gibson' } })
    expect(isFailure(outcome)).toBe(true)
    if (isFailure(outcome)) expect(outcome.reason).toMatch(/^the planner stopped: /)
  })
})
