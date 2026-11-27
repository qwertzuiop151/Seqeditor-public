// The Custom cloning window does not plan inside its own render (whole-app review stage 2, cc2-04): it hands a job to useCloningPlan and draws what comes back. That the window asks with a job and
// runs no planner is run on the mounted window (theWindowAsksForAPlanWithAJobAndRunsNoPlannerWhileItDrawsItself.test.tsx), what the worker answers in thePlanningWorkerAnswersARequestWithItsIdAndTheOutcomeOfItsJob.test.ts,
// what the hook and the client do in their own tests (useCloningPlan...tsx, cloningPlanClient...ts). What stays here are guards of the source of the window that those cannot see: the wiring of its props.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const view = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')

describe('CloningView', () => {
  it('names no planner and no job runner: the plan comes from useCloningPlan, asked for with a job', () => {
    // the whole family (the entry point, the runner the worker calls, the planner of every chemistry), not only the entry point
    // (the type Chemistry comes from the file of the entry point: a type import names no function)
    const code = view.replace(/import type \{[^}]*\} from '\.\/planCloning'/, '')
    expect(code.match(/\b(planCloning|runCloningPlanJob|planGibson|planTypeIIS|planHybrid)\b/g)).toBeNull()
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
