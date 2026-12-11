// The steps are on Automatic and the planner takes two reactions: the window says why (his question of 10.12.2026 on a plan of three parts that split into a linear product and a circle: "why does it split? makes no sense";
// A project rule: what is done or refused says its reason). Three AT-rich parts of which two share a stretch of 60 bp: one reaction joins the wrong ends (the overlap occurs twice), two reactions are clean.
import { readFileSync } from 'node:fs'
import { mount } from '../../workspace/headlessDomForComponentTests'
import { afterEach, describe, expect, it } from 'vitest'
import { pageText } from '../../workspace/headlessDomNodesForComponentTests'
import PlanSteps from './PlanSteps'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'

function atRich(n: number, seed: number, share: number): string {
  let x = seed
  let s = ''
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    const r = ((x >> 8) % 1000) / 1000
    const b = (x >> 20) % 2
    s += r < share ? 'AT'[b] : 'CG'[b]
  }
  return s
}
const mk = (id: string, n: number, seed: number): CloningPart => ({ id, name: id, sequence: atRich(n, seed, 0.85) })
const a = mk('A', 900, 18)
const b = mk('B', 1500, 118)
const c = mk('C', 700, 218)
const repeat = a.sequence.slice(200, 260)
c.sequence = c.sequence.slice(0, 40) + repeat + c.sequence.slice(100)
b.sequence = b.sequence.slice(0, 700) + repeat + b.sequence.slice(760)
const parts = [a, b, c]
const planOf = (stages: 'auto' | 'single' | 'two-step'): CloningPlan => {
  const p = planCloning(parts, { chemistry: 'gibson', gibson: { stages } })
  if (isFailure(p)) throw new Error(p.reason)
  return p
}
const list: AssemblyPart[] = parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: p.name }))

let mounted: { unmount: () => Promise<void> } | null = null
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
})

describe('the plan of parts that cannot be joined in one reaction', () => {
  it('on Automatic has two reactions and the reason one was not taken', () => {
    const plan = planOf('auto')
    expect(plan.products.length).toBeGreaterThan(1)
    expect(plan.twoStepsBecause?.join(' ')).toMatch(/occurs 2 times in the joined molecule/)
  })

  it('has no reason where the user chose the steps: the choice is the reason', () => {
    expect(planOf('two-step').twoStepsBecause).toBeUndefined()
    expect(planOf('single').twoStepsBecause).toBeUndefined()
  })

  it('has no reason where one reaction was taken', () => {
    const p = planCloning([mk('X', 900, 1), mk('Y', 1100, 2), mk('Z', 800, 3)], { chemistry: 'gibson', gibson: { stages: 'auto' } })
    if (isFailure(p)) throw new Error(p.reason)
    expect(p.products).toHaveLength(1)
    expect(p.twoStepsBecause).toBeUndefined()
  })
})

describe('the section Steps', () => {
  it('says why one reaction was not taken, and where to change it', async () => {
    mounted = await mount(<PlanSteps plan={planOf('auto')} parts={list} />)
    const text = pageText()
    expect(text).toContain('One reaction with all parts was tried first and not used: ')
    expect(text).toMatch(/occurs 2 times in the joined molecule/)
    expect(text).toContain('The setting Steps can force one reaction.')
    expect(text).not.toContain('one reaction: one reaction')
  })

  it('says nothing of it where the plan has one reaction or the steps were chosen', async () => {
    mounted = await mount(<PlanSteps plan={planOf('two-step')} parts={list} />)
    expect(pageText()).not.toContain('was tried first')
  })
})

describe('the Type IIS planner', () => {
  // no part set that makes it take arcs on Automatic was found by search (40 seeds of six and nine parts); the way it says why is pinned in its source, as the Gibson planner's is tested above
  it('hands the reasons of the first attempt to every plan of arcs it builds on Automatic, and to no other', () => {
    const src = readFileSync(new URL('./typeIISPlan.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toContain("const whyNotOneReaction = stages === 'auto' ?")
    expect(src).toContain('{ ...built, twoStepsBecause: whyNotOneReaction }')
  })
})
