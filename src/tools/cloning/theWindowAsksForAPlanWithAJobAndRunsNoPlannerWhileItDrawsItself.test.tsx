// Why this test exists (review of the tests, layer D, finding clt1-04): "CloningView calls no planner" was a search for the word planCloning in the source of the window. The window could plan in its render
// through another function of the family (runCloningPlanJob, the function the worker calls, or a planner of a chemistry) and pass. The real window is mounted here with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts, imported first), with every planner and the planning job wrapped by a counter, and the client that hands a job to the worker replaced by one that
// keeps the jobs it was asked for. Replaced besides: the oligo tables (an empty set), the right column, the badge and the chooser widget, which need the application around them.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from '../../enzymes/localStorageMock'
import { addAssemblyPart, clearAssemblyParts, resetAssemblyPartsCache } from './assemblyParts'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import type { CloningPlanJob } from './cloningPlanJob'
import CloningView from './CloningView'

const seen = vi.hoisted(() => ({ planners: [] as string[], jobs: [] as unknown[] }))
vi.mock('../../io/useOligoTables', () => {
  // the shape of the real hook's result where no list is loaded: `tables` is always there (the window asks which list is chosen)
  const tables = { tables: [], merged: { oligos: [] } }
  return { useOligoTables: () => tables }
})
vi.mock('./PlanResult', () => ({ default: () => null }))
vi.mock('../../ui/WipBadge', () => ({ default: () => null }))
vi.mock('../../enzymes/EnzymeCombobox', () => ({ default: () => null }))
// the client of the worker: the job is kept, no plan comes back (the window draws what it has)
vi.mock('./cloningPlanClient', () => ({
  requestCloningPlan: (job: unknown) => {
    seen.jobs.push(job)
    return () => undefined
  },
}))
// every function that plans, counted whoever calls it
vi.mock('./planCloning', async (original) => {
  const m = await original<typeof import('./planCloning')>()
  return { ...m, planCloning: (...a: Parameters<typeof m.planCloning>) => (seen.planners.push('planCloning'), m.planCloning(...a)) }
})
vi.mock('./gibsonPlan', async (original) => {
  const m = await original<typeof import('./gibsonPlan')>()
  return { ...m, planGibson: (...a: Parameters<typeof m.planGibson>) => (seen.planners.push('planGibson'), m.planGibson(...a)) }
})
vi.mock('./typeIISPlan', async (original) => {
  const m = await original<typeof import('./typeIISPlan')>()
  return { ...m, planTypeIIS: (...a: Parameters<typeof m.planTypeIIS>) => (seen.planners.push('planTypeIIS'), m.planTypeIIS(...a)) }
})
vi.mock('./hybridPlan', async (original) => {
  const m = await original<typeof import('./hybridPlan')>()
  return { ...m, planHybrid: (...a: Parameters<typeof m.planHybrid>) => (seen.planners.push('planHybrid'), m.planHybrid(...a)) }
})
vi.mock('./cloningPlanJob', async (original) => {
  const m = await original<typeof import('./cloningPlanJob')>()
  return { ...m, runCloningPlanJob: (...a: Parameters<typeof m.runCloningPlanJob>) => (seen.planners.push('runCloningPlanJob'), m.runCloningPlanJob(...a)) }
})

const dom = shim as { Element: { prototype: object } }
// the window has a <select> (Steps), whose options react-dom counts at mount: the stand-in element has none
Object.defineProperty(dom.Element.prototype, 'options', { get: () => [] })
const api = { openFile: () => undefined, openToolResult: () => undefined } as unknown as Parameters<typeof CloningView>[0]['api']

beforeEach(() => {
  installLocalStorageMock()
  resetAssemblyPartsCache()
  seen.planners.length = 0
  seen.jobs.length = 0
})
afterEach(() => clearAssemblyParts())

describe('the Custom cloning window', () => {
  it('asks for a plan with a job, once for the parts it has and again for a part added, and no planner runs while it draws itself', async () => {
    addAssemblyPart({ name: 'P1', sequence: randomDna(600, 1, ALL_SITES), source: 'P1' })
    addAssemblyPart({ name: 'P2', sequence: randomDna(500, 2, ALL_SITES), source: 'P2' })
    const m = await mount(<CloningView api={api} />)
    try {
      expect(seen.jobs).toHaveLength(1)
      const first = seen.jobs[0] as CloningPlanJob
      expect(first.parts.map((p) => p.name)).toEqual(['P1', 'P2'])
      expect(first.options.chemistry).toBe('typeIIS')
      // a part added: the window draws again and asks again, with the three parts
      await settled(() => void addAssemblyPart({ name: 'P3', sequence: randomDna(700, 3, ALL_SITES), source: 'P3' }))
      await act(async () => undefined)
      expect(seen.jobs).toHaveLength(2)
      expect((seen.jobs[1] as CloningPlanJob).parts.map((p) => p.name)).toEqual(['P1', 'P2', 'P3'])
      // and nothing of what plans was called by the window itself: the planning is the client's, off the render path
      expect(seen.planners).toEqual([])
    } finally {
      await m.unmount()
    }
  })

  // REVISED in the UI prototype P4: the one-part sentence keeps "At least two parts close into a circle." and says how the next part is added
  it('asks for no plan of one part, and says how the next part is added', async () => {
    addAssemblyPart({ name: 'P1', sequence: randomDna(600, 1, ALL_SITES), source: 'P1' })
    const m = await mount(<CloningView api={api} />)
    try {
      expect(seen.jobs).toEqual([])
      expect(shim.document.body.textContent).toContain('1 part. At least two parts close into a circle; add another with Add to Custom cloning in the right-click menu of a selection or feature on a map.')
    } finally {
      await m.unmount()
    }
  })
})
