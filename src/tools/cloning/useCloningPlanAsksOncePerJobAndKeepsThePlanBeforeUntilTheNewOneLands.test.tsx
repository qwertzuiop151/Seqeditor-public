// The window's plan, made off its render path (whole-app review stage 2, cc2-04). The real hook is mounted with react-dom on a DOM stand-in (workspace/headlessDomForComponentTests.ts,
// which has to be imported first); the web worker is replaced by one that answers when the test says so, with what the real worker answers. What is counted is the number of
// planning runs, not time: drawing the window as often as it likes asks for ONE plan per job, and the plan that was made before stays on screen, with the parts it was made
// from, until the new one lands.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetCloningPlanClient } from './cloningPlanClient'
import { runCloningPlanJob, type CloningPlanJob } from './cloningPlanJob'
import { useCloningPlan } from './useCloningPlan'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

interface Request {
  id: number
  job: CloningPlanJob
}
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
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
  answer(index = this.posted.length - 1) {
    const req = this.posted[index]
    this.onmessage?.({ data: { id: req.id, plan: runCloningPlanJob(req.job) } })
  }
}
const planningRuns = () => FakeWorker.all.reduce((n, w) => n + w.posted.length, 0)

const jobOf = (seed: number): CloningPlanJob => ({
  parts: [0, 1, 2].map((i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(500, seed + i, ALL_SITES) })),
  options: { chemistry: 'gibson', gibson: {} },
})

let seen: ReturnType<typeof useCloningPlan<string>> | null = null
function Probe({ job, meta, noise }: { job: CloningPlanJob | null; meta: string; noise?: number }) {
  seen = useCloningPlan(job, meta)
  return <span data-noise={noise}>{seen.pending ? 'pending' : 'done'}</span>
}

beforeEach(() => {
  FakeWorker.all = []
  seen = null
  vi.stubGlobal('Worker', FakeWorker)
  resetCloningPlanClient()
})
afterEach(() => {
  resetCloningPlanClient()
  vi.unstubAllGlobals()
})

describe('the window draws a plan that is made off its render path', () => {
  it('asks for ONE plan per job, however often the window is drawn', async () => {
    const job = jobOf(1)
    const { render, unmount } = await mount(<Probe job={job} meta="one" />)
    for (let i = 0; i < 5; i++) await render(<Probe job={job} meta="one" noise={i} />) // drawn again and again: a rename, a click, a keystroke elsewhere in the window
    expect(planningRuns()).toBe(1)
    await unmount()
  })

  it('has no plan at first, is drawn at once, and has the plan when it lands, with the parts it was made from', async () => {
    const job = jobOf(1)
    const { unmount } = await mount(<Probe job={job} meta="the first list" />)
    expect(seen?.plan).toBeNull()
    expect(seen?.pending).toBe(true)
    await settled(() => FakeWorker.all[0].answer())
    expect(seen?.pending).toBe(false)
    expect(seen?.plan && !isFailure(seen.plan)).toBe(true)
    expect(seen?.planned?.meta).toBe('the first list')
    expect(seen?.planned?.job).toBe(job)
    await unmount()
  })

  it('asks again for a NEW job, and until that plan lands the plan before it stays, with its own parts', async () => {
    const first = jobOf(1)
    const second = jobOf(7)
    const { render, unmount } = await mount(<Probe job={first} meta="the first list" />)
    await settled(() => FakeWorker.all[0].answer())
    const planBefore = seen?.plan
    await render(<Probe job={second} meta="the second list" />)
    expect(planningRuns()).toBe(2)
    expect(seen?.pending).toBe(true)
    expect(seen?.plan).toBe(planBefore) // what is on screen is still the first plan ...
    expect(seen?.planned?.meta).toBe('the first list') // ... with the list it was made from, not with the new one
    expect(seen?.planned?.job).toBe(first)
    await settled(() => FakeWorker.all[0].answer())
    expect(seen?.pending).toBe(false)
    expect(seen?.plan).not.toBe(planBefore)
    expect(seen?.planned?.meta).toBe('the second list')
    expect(seen?.planned?.job).toBe(second)
    await unmount()
  })

  it('has no plan at once when there is nothing to plan, and asks for nothing', async () => {
    const { render, unmount } = await mount(<Probe job={jobOf(1)} meta="a" />)
    await settled(() => FakeWorker.all[0].answer())
    expect(seen?.plan).not.toBeNull()
    await render(<Probe job={null} meta="b" />)
    expect(seen?.plan).toBeNull()
    expect(seen?.pending).toBe(false)
    expect(planningRuns()).toBe(1)
    // and the plan of the list before does not come back for the next job: nothing is on screen until the plan of that job lands
    await render(<Probe job={jobOf(9)} meta="c" />)
    expect(seen?.plan).toBeNull()
    expect(seen?.planned).toBeNull()
    expect(seen?.pending).toBe(true)
    expect(planningRuns()).toBe(2)
    await unmount()
  })

  it('stops the job of a window that goes while it runs, and nothing is set after it is gone', async () => {
    const { unmount } = await mount(<Probe job={jobOf(1)} meta="a" />)
    await unmount()
    expect(FakeWorker.all[0].terminated).toBe(true)
    const errors: unknown[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args))
    FakeWorker.all[0].answer() // a reply that was already on its way
    spy.mockRestore()
    expect(errors).toEqual([])
  })
})
