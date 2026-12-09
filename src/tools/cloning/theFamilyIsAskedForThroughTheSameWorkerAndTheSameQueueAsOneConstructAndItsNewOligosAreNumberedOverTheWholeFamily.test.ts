// A FAMILY of constructs is planned off the page like one construct (cloningPlanClient.ts, planCloningWorker.ts): the request carries `family` and its reply too, the id of the request is echoed, one job runs at a
// time and the newest wins whichever kind it is, and the plan of the construct on screen comes back with the new oligos of the WHOLE family numbered once each, in an order that does not depend on which member
// is on screen. The expected oligos are read off the plans' own primers (the bases), not off the numbering.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestCloningPlan, requestFamilyPlan, resetCloningPlanClient } from './cloningPlanClient'
import { runCloningFamilyJob, type CloningFamilyJob, type FamilyOutcome } from './cloningFamilyJob'
import { runCloningPlanJob, type CloningPlanJob } from './cloningPlanJob'
import { randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import type { FamilyWorkerReply, FamilyWorkerRequest, PlanWorkerReply, PlanWorkerRequest } from './planCloningWorker'

vi.mock('../../io/errorLog', () => ({ recordHandledError: vi.fn() }))

const part = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(len, seed) })
const BB = part('Backbone', 2000, 11)
const P1 = part('Part1', 600, 12)
const P3 = part('Part3', 700, 13)
const memberJob = (module: CloningPart): CloningPlanJob => ({ parts: [BB, P1, module, P3], options: { chemistry: 'gibson', gibson: { stages: 'single' } } })
const MODULES = [part('Module2a', 450, 21), part('Module2b', 520, 22), part('Module2c', 580, 23)]
/** A family of the constructs with these modules, in the order of the strip. */
const job = (modules: number[]): CloningFamilyJob => ({ members: modules.map((i) => memberJob(MODULES[i])), order: modules.map((_, k) => k) })

const primersOf = (plan: CloningPlan) => plan.primers.map((p) => [p.sequence.toUpperCase(), p.name] as const)

describe('the plan of a family', () => {
  it('is the plan of the first construct with every new oligo named by one number over the whole family, and the oligos every construct uses come first', () => {
    const out = runCloningFamilyJob(job([0, 1, 2]))
    expect(isFailure(out.plan)).toBe(false)
    const plan = out.plan as CloningPlan
    // the names in the plan of the first construct are the names of the family list, by the bases
    const nameOfBases = new Map(out.oligos.map((o) => [o.sequence, o.name]))
    for (const [bases, name] of primersOf(plan)) expect(nameOfBases.get(bases), `name of ${bases}`).toBe(name)
    // one number for each distinct sequence, ascending without a gap
    const numbers = out.oligos.filter((o) => !o.existing).map((o) => Number(o.name.replace('Primer ', '')))
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
    // the oligos that every construct uses stand first
    const uses = out.oligos.map((o) => o.usedBy.length)
    expect(uses).toEqual([...uses].sort((a, b) => b - a))
    expect(out.counts.family).toBe(out.oligos.length)
    expect(out.counts.sharedByAll).toBe(out.oligos.filter((o) => o.usedBy.length === 3).length)
  })

  it('numbers an oligo the same whichever construct is on screen, because the numbers follow the place in the strip', () => {
    // the same three constructs, asked once with construct 1 first and once with construct 3 first (the order says where each stands in the strip)
    const first = runCloningFamilyJob({ members: [memberJob(MODULES[0]), memberJob(MODULES[1]), memberJob(MODULES[2])], order: [0, 1, 2] })
    const third = runCloningFamilyJob({ members: [memberJob(MODULES[2]), memberJob(MODULES[0]), memberJob(MODULES[1])], order: [2, 0, 1] })
    const nameOf = (o: FamilyOutcome) => new Map(o.oligos.map((x) => [x.sequence, x.name]))
    expect(nameOf(third)).toEqual(nameOf(first))
  })

  it('says why, and keeps nothing, where the planner stops', () => {
    const bad = { members: [{ parts: [{ id: 'A', name: 'A' }, part('B', 700, 2)] as unknown as CloningPart[], options: { chemistry: 'gibson' as const } }, memberJob(MODULES[0])] }
    const out = runCloningFamilyJob(bad)
    expect(isFailure(out.plan)).toBe(true)
    expect(out.oligos).toEqual([])
  })
})

interface Posted {
  id: number
  job?: CloningPlanJob
  family?: CloningFamilyJob
}
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e?: { message?: string }) => void) | null = null
  onmessageerror: (() => void) | null = null
  posted: Posted[] = []
  terminated = false
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(req: Posted) {
    this.posted.push(req)
  }
  terminate() {
    this.terminated = true
  }
  /** What the real worker sends back for the request at `index` (planCloningWorker.ts). */
  answer(index = this.posted.length - 1) {
    const req = this.posted[index]
    this.onmessage?.({ data: req.family ? ({ id: req.id, family: runCloningFamilyJob(req.family) } satisfies FamilyWorkerReply) : ({ id: req.id, plan: runCloningPlanJob(req.job!) } satisfies PlanWorkerReply) })
  }
}

beforeEach(() => {
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
  resetCloningPlanClient()
})
afterEach(() => {
  resetCloningPlanClient()
  vi.unstubAllGlobals()
})

describe('a family asked for', () => {
  it('goes to the worker as a request with `family`, and its outcome is handed back once, when the worker has made it', () => {
    const done = vi.fn()
    requestFamilyPlan(job([0, 1]), done)
    expect(FakeWorker.all).toHaveLength(1)
    const sent = FakeWorker.all[0].posted[0] as unknown as FamilyWorkerRequest
    expect(sent.family.members).toHaveLength(2)
    expect('job' in sent).toBe(false)
    expect(done).not.toHaveBeenCalled()
    FakeWorker.all[0].answer()
    expect(done).toHaveBeenCalledTimes(1)
    expect((done.mock.calls[0][0] as FamilyOutcome).counts.family).toBeGreaterThan(0)
    FakeWorker.all[0].answer() // a second reply of the same request is nobody's
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('shares the queue with the plan of one construct: the newest of the two wins, and the older one is given up with its worker', () => {
    const family = vi.fn()
    const single = vi.fn()
    requestFamilyPlan(job([0, 1]), family)
    const first = FakeWorker.all[0]
    requestCloningPlan(memberJob(MODULES[0]), single)
    expect(first.terminated).toBe(true)
    expect(FakeWorker.all).toHaveLength(2)
    FakeWorker.all[1].answer()
    expect(single).toHaveBeenCalledTimes(1)
    expect(family).not.toHaveBeenCalled()
    // a reply of the other kind than the one asked for is no answer to it
    requestFamilyPlan(job([0, 2]), family)
    const w = FakeWorker.all[FakeWorker.all.length - 1]
    w.onmessage?.({ data: { id: (w.posted[0] as Posted).id, plan: runCloningPlanJob(memberJob(MODULES[0])) } satisfies PlanWorkerReply })
    expect(family).not.toHaveBeenCalled()
  })

  it('is run on the page, in a later task, where there is no worker', async () => {
    vi.stubGlobal('Worker', class { constructor() { throw new Error('no workers here') } })
    resetCloningPlanClient()
    const done = vi.fn()
    requestFamilyPlan(job([0, 1]), done)
    expect(done).not.toHaveBeenCalled()
    await new Promise((r) => setTimeout(r, 30))
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('the planning worker', () => {
  const posted: (PlanWorkerReply | FamilyWorkerReply)[] = []
  it('answers a request that carries `family` with its id and the outcome, and one that carries `job` as it always did', async () => {
    posted.length = 0
    const scope = { postMessage: (m: unknown) => void posted.push(m as PlanWorkerReply), onmessage: undefined as undefined | ((e: { data: PlanWorkerRequest | FamilyWorkerRequest }) => void) }
    vi.stubGlobal('self', scope)
    vi.resetModules()
    await import('./planCloningWorker')
    scope.onmessage!({ data: { id: 5, family: job([0, 1]) } })
    scope.onmessage!({ data: { id: 6, job: memberJob(MODULES[0]) } })
    expect(posted.map((r) => r.id)).toEqual([5, 6])
    expect('family' in posted[0] && posted[0].family.oligos.length).toBeGreaterThan(0)
    expect('plan' in posted[1] && isFailure(posted[1].plan)).toBe(false)
  })
})
