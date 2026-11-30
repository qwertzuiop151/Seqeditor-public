// The maps that are made from a plan (the product, the assembly map) open with the enzymes the plan used ticked, so that their cut sites are shown at once (30.11.2026).
// The enzymes of a plan are read from its own records (`enzymesOfPlan`); the expectation here does not use that function: an enzyme is used where the recognition site of it stands in the TAIL of a primer
// (written out below for the five enzymes the planners offer by default, both strands), and a Gibson plan uses none. The windows that open the documents hand the enzymes on (a source guard: the views reach
// css the node tests cannot load); what the opened window shows is measured in the packaged build (dev/harness/ui-review-maps-of-a-plan-open-with-the-enzymes-of-the-plan-ticked-packaged-build.mjs).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { enzymesOfPlan } from './planEnzymes'
import { planCloning, type PlanOptions } from './planCloning'

const SITES: Record<string, string> = { BsaI: 'GGTCTC', BsmBI: 'CGTCTC', BbsI: 'GAAGAC', SapI: 'GCTCTTC', AarI: 'CACCTGC' }
const usedBySites = (plan: CloningPlan): string[] =>
  Object.entries(SITES)
    .filter(([, site]) => plan.primers.some((p) => (p.tail ?? '').toUpperCase().includes(site) || (p.tail ?? '').toUpperCase().includes(revComp(site))))
    .map(([name]) => name)
    .sort()

const partsOf = (seed: number): CloningPart[] =>
  Array.from({ length: 3 + (seed % 3) }, (_, i) => ({ id: `p${i}`, name: `Part ${i + 1}`, sequence: randomDna(500 + 60 * i, seed * 31 + i, ALL_SITES) }))

describe('the enzymes of a plan', () => {
  const ways: [string, PlanOptions][] = [
    ['typeIIS single', { chemistry: 'typeIIS', typeIIS: { stages: 'single' } }],
    ['typeIIS two-step', { chemistry: 'typeIIS', typeIIS: { stages: 'two-step' } }],
    ['typeIIS one-pot', { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot' } }],
    ['hybrid', { chemistry: 'hybrid' }],
  ]
  it('are the ones whose recognition sites the tails of its primers carry, in every way of planning', () => {
    let checked = 0
    for (let seed = 1; seed <= 8; seed++) {
      for (const [label, options] of ways) {
        const plan = planCloning(partsOf(seed), options)
        if (isFailure(plan)) continue
        checked++
        const used = [...enzymesOfPlan(plan)].sort()
        expect(used.length, `${label} seed ${seed}: a Type IIS plan uses an enzyme`).toBeGreaterThan(0)
        expect(used, `${label} seed ${seed}`).toEqual(usedBySites(plan))
      }
    }
    expect(checked).toBeGreaterThanOrEqual(16)
  })

  it('are none for a Gibson plan, and fewer than the candidates the planner considered for a plan that uses one', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const gibson = planCloning(partsOf(seed), { chemistry: 'gibson' })
      expect(isFailure(gibson)).toBe(false)
      if (!isFailure(gibson)) expect(enzymesOfPlan(gibson)).toEqual([])
      const typeIIS = planCloning(partsOf(seed), { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
      if (!isFailure(typeIIS)) expect(enzymesOfPlan(typeIIS).length).toBeLessThan(typeIIS.enzymes.length)
    }
  })
})

describe('the windows that open a map of a plan hand the enzymes of the plan on', () => {
  const read = (file: string): string => readFileSync(join(__dirname, file), 'utf8').replace(/\r\n/g, '\n')
  it('Custom cloning: "Open product" and "Open assembly map" (both maps made from the plan)', () => {
    const src = read('PlanResult.tsx')
    expect(src.match(/\{ enzymes: enzymesOfPlan\(plan\) \}\)/g)).toHaveLength(2)
    expect(src).toMatch(/api\.openFile\(`\$\{name\}\.gb`, [^\n]*\{ enzymes: enzymesOfPlan\(plan\) \}\)/)
    expect(src).toMatch(/api\.openFile\(`\$\{name\} assembly map\.gb`, [^\n]*\{ enzymes: enzymesOfPlan\(plan\) \}\)/)
  })
  it('Golden Gate: "Open product" with the enzyme of the system', () => {
    expect(read('../goldengate/GoldenGateView.tsx')).toMatch(/onOpenFile\(`\$\{name\}\.gb`, [^\n]*\{ enzymes: enzyme \? \[enzyme\.name\] : \[\] \}\)/)
  })
  it('the workspace seeds the window it opens with them, and the type of the call says so', () => {
    const workspace = read('../../workspace/Workspace.tsx')
    expect(workspace).toMatch(/openFile: \(filename, content, options\) => openInNewWindow\(new File\(\[content\], filename\), \{ neverSaved: true, enzymes: options\?\.enzymes \}\)/)
    expect(workspace).toMatch(/prepareWindow\(id, file\.name, opts\?\.enzymes\)/)
    expect(workspace).toMatch(/seedFilterForEditor\(id, store, constructKey\(docSourcePath\.current\[id\], title\), enzymes\)/)
    expect(read('../toolTypes.ts')).toMatch(/openFile: \(filename: string, content: string, options\?: \{ enzymes\?: readonly string\[\] \}\) => void/)
  })
})
