// The plan a saved Custom cloning window comes back with (cloningDocument.ts) is the plan on screen as long as the window is asked what it was asked when the file was saved: the planners are not asked at
// all, whatever else changed (the oligo tables, the enzyme library of this PC), and the plan is not pending. Once an input is changed the plan is made anew, the saved one standing (dimmed) until the new one
// lands, and when the inputs are the saved ones again the saved plan is the plan again. The real hook is mounted on a DOM stand-in; the worker answers when the test says so.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetCloningPlanClient } from './cloningPlanClient'
import { runCloningPlanJob, type CloningPlanJob } from './cloningPlanJob'
import { useCloningPlan, type RestoredPlan } from './useCloningPlan'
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

const savedJob = jobOf(1)
const savedPlan = runCloningPlanJob(savedJob)

let seen: ReturnType<typeof useCloningPlan<string>> | null = null
function Probe({ job, restored }: { job: CloningPlanJob | null; restored?: RestoredPlan<string> }) {
  seen = useCloningPlan(job, 'now', restored)
  return <span>{seen.pending ? 'pending' : 'done'}</span>
}
const restoredOf = (answers: boolean): RestoredPlan<string> => ({ planned: { plan: savedPlan, job: savedJob, meta: 'saved parts' }, answers })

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

describe('a plan a saved window came back with', () => {
  it('is the plan on screen at once, with the parts it was made for, and no planner is asked, however the window is drawn and whatever job it would make now', () => {
    return (async () => {
      const { render, unmount } = await mount(<Probe job={jobOf(50)} restored={restoredOf(true)} />)
      expect(seen?.plan).toBe(savedPlan)
      expect(seen?.planned?.meta).toBe('saved parts')
      expect(seen?.planned?.job).toBe(savedJob)
      expect(seen?.pending).toBe(false)
      for (let i = 0; i < 4; i++) await render(<Probe job={jobOf(60 + i)} restored={restoredOf(true)} />) // the oligo tables arrived, the enzyme library changed: another job each time
      expect(planningRuns()).toBe(0)
      expect(seen?.plan).toBe(savedPlan)
      expect(isFailure(savedPlan)).toBe(false)
      await unmount()
    })()
  })

  it('is kept on screen when the inputs change, with a plan on its way, until the new plan lands: then the new plan is the plan', async () => {
    const { render, unmount } = await mount(<Probe job={jobOf(50)} restored={restoredOf(true)} />)
    const changed = jobOf(70)
    await render(<Probe job={changed} restored={restoredOf(false)} />)
    expect(planningRuns()).toBe(1)
    expect(seen?.plan).toBe(savedPlan) // the saved plan stays, as the plan before it does for any plan
    expect(seen?.pending).toBe(true)
    await settled(() => FakeWorker.all[0].answer())
    expect(seen?.pending).toBe(false)
    expect(seen?.plan).not.toBe(savedPlan)
    expect(seen?.planned?.job).toBe(changed)
    expect(seen?.planned?.meta).toBe('now')
    await unmount()
  })

  it('is the plan again when the inputs are the saved ones again, and no further plan is asked for', async () => {
    const { render, unmount } = await mount(<Probe job={jobOf(50)} restored={restoredOf(false)} />)
    expect(planningRuns()).toBe(1) // the window opened already differing from the file: planned as always
    await render(<Probe job={jobOf(50)} restored={restoredOf(true)} />)
    expect(seen?.plan).toBe(savedPlan)
    expect(seen?.pending).toBe(false)
    expect(planningRuns()).toBe(1)
    await unmount()
  })

  it('a window with no saved plan plans exactly as it did before', async () => {
    const job = jobOf(5)
    const { render, unmount } = await mount(<Probe job={job} />)
    for (let i = 0; i < 3; i++) await render(<Probe job={job} />)
    expect(planningRuns()).toBe(1)
    expect(seen?.plan).toBeNull()
    await settled(() => FakeWorker.all[0].answer())
    expect(seen?.planned?.job).toBe(job)
    await unmount()
  })
})
