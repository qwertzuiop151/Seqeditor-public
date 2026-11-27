// Why this test exists (review of the tests, layer D, finding clt1-03): the only test of the real planning worker was the text `runCloningPlanJob(job)` in its source. The reply protocol (the id of the
// request is echoed, the plan of THAT job is posted) was run by no test: the tests of the client and of the hook answer from a stand-in worker that replies by itself, so a worker that
// answered with another id (the client drops every reply of an id it does not wait for, the window never got a plan) passed. The real module is loaded here with `self` replaced by a scope that keeps
// what the worker posts, and its onmessage is called as the page's postMessage would call it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import type { CloningPlan } from './cloningTypes'
import type { CloningPlanJob } from './cloningPlanJob'
import type { PlanWorkerReply, PlanWorkerRequest } from './planCloningWorker'

interface Scope {
  postMessage: (message: unknown) => void
  onmessage?: (e: { data: PlanWorkerRequest }) => void
}
const posted: PlanWorkerReply[] = []
let scope: Scope

beforeEach(async () => {
  posted.length = 0
  scope = { postMessage: (message) => void posted.push(message as PlanWorkerReply) }
  vi.stubGlobal('self', scope)
  vi.resetModules()
  await import('./planCloningWorker') // sets self.onmessage
})
afterEach(() => vi.unstubAllGlobals())

const part = (name: string, len: number, seed: number) => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
const gibsonJob: CloningPlanJob = { parts: [part('P1', 800, 601), part('P2', 700, 602), part('P3', 900, 603)], options: { chemistry: 'gibson', gibson: { stages: 'single' } } }
const send = (id: number, job: CloningPlanJob) => scope.onmessage!({ data: { id, job } })

describe('the planning worker', () => {
  it('answers a request with the id of the request and the plan of its job', () => {
    send(7, gibsonJob)
    expect(posted).toHaveLength(1)
    expect(posted[0].id).toBe(7)
    const plan = posted[0].plan as CloningPlan
    // the plan of these three parts: one circle of their 2400 bases, made in one reaction from three PCR products
    expect('failed' in plan).toBe(false)
    expect(plan.target).toHaveLength(800 + 700 + 900)
    expect(plan.amplicons.map((a) => a.name).sort()).toEqual(['P1', 'P2', 'P3'])
  })

  it('echoes the id of each request, not a number of its own, and answers each with the plan of its own job', () => {
    send(3, gibsonJob)
    send(11, { parts: [part('A', 600, 1), part('B', 700, 2)], options: { chemistry: 'gibson', gibson: { stages: 'single' } } })
    expect(posted.map((r) => r.id)).toEqual([3, 11])
    expect((posted[0].plan as CloningPlan).amplicons.map((a) => a.name).sort()).toEqual(['P1', 'P2', 'P3'])
    expect((posted[1].plan as CloningPlan).amplicons.map((a) => a.name).sort()).toEqual(['A', 'B'])
  })

  it('answers a job the planners refuse with the refusal, and a job that makes a planner throw with the reason it stopped', () => {
    send(1, { parts: [part('A', 600, 1), part('B', 700, 2)], options: { chemistry: 'typeIIS', typeIIS: { enzymes: ['NoSuchEnzymeXYZ'] } } })
    expect(posted[0].id).toBe(1)
    const refused = posted[0].plan as { failed?: boolean; details: string[] }
    expect(refused.failed).toBe(true)
    expect(refused.details.join(' ')).toMatch(/NoSuchEnzymeXYZ is not in the enzyme library/)
    // a part with no bases at all is no input the planners were written for: the worker still answers, with the reason
    send(2, { parts: [{ id: 'A', name: 'A' }, part('B', 700, 2)] as unknown as CloningPlanJob['parts'], options: { chemistry: 'gibson' } })
    expect(posted[1].id).toBe(2)
    expect((posted[1].plan as { reason: string }).reason).toMatch(/^the planner stopped: /)
  })
})
