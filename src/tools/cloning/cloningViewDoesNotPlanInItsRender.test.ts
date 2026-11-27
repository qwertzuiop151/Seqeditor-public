// The Custom cloning window does not plan inside its own render (whole-app review stage 2, cc2-04): it hands a job to useCloningPlan and draws what comes back. A source guard,
// because the window cannot be mounted in the node test environment; what the hook and the worker do is pinned by their own tests (useCloningPlan...tsx, cloningPlanClient...ts).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const view = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')
const worker = readFileSync(new URL('./planCloningWorker.ts', import.meta.url), 'utf8')

describe('CloningView', () => {
  it('calls no planner: the plan comes from useCloningPlan, asked for with a job', () => {
    expect(/\bplanCloning\(/.test(view), 'planCloning( in the window').toBe(false)
    expect(/\bplanCloning\b/.test(view.replace(/import type \{[^}]*\} from '\.\/planCloning'/, ''))).toBe(false)
    expect(/useCloningPlan\(job,/.test(view)).toBe(true)
  })

  it('draws the plan together with the parts and the input it was made from, not the ones of the moment', () => {
    expect(/<PlanResult[^>]*\sinput=\{planned\?\.job\.parts \?\? planInput\}/.test(view)).toBe(true)
    expect(/<PlanResult[^>]*\sparts=\{planned\?\.meta \?\? parts\}/.test(view)).toBe(true)
  })

  it('shows the junctions of a plan next to the parts only while the plan is one for this list of parts', () => {
    expect(/<PartsColumn[^>]*\splan=\{planIsOfThisList\(planned\?\.meta, parts\) \? okPlan : null\}/.test(view)).toBe(true)
  })

  it('says that two parts are needed only for one part, not for a plan that is on its way', () => {
    expect(/parts\.length === 1 &&[^\n]*At least two parts close into a circle\./.test(view)).toBe(true)
  })
})

describe('the worker', () => {
  it('answers a request with the plan of the one function the window used to call itself', () => {
    expect(worker.includes('runCloningPlanJob(job)')).toBe(true)
  })
})
