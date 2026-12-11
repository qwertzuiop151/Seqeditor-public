// The section "Steps" as one sentence per tube and the products that go into it as numbered chips (issue #244, variant C of four drawn variants, 08.12.2026). The PCRs of a tube were behind a button of the section until 10.12.2026; they are the rows
// of the table of the PCRs now (pcrTable.ts, his idea of that day), and the model keeps their rows: the table reads its labels and its click from them.
//
// The model (planTubeSteps.ts) reads the STRUCTURE of the plan: the products of the reactions, the amplicons and the parts. What it says is checked here against the OTHER description of the same plan that the planners
// write, the lines of the steps as text (`plan.stages[].reactions[]`), read by plain string splitting: how many PCRs a tube has, which part each PCR is of, which two oligos it takes, and which molecules the reaction
// joins must be the same in both. Where the plan has a shape the model cannot say for sure, it answers null and the window keeps the list of lines.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { planHybrid } from './hybridPlan'
import { part, partsOfLength } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { productLabelOfTube, sentenceOfTube, tubeStepsOfPlan } from './planTubeSteps'
import { formatNumber } from '../../util/formatNumber'

const planOf = (parts: CloningPart[], options: Parameters<typeof planCloning>[1]): CloningPlan => {
  const p = planCloning(parts, options)
  if (isFailure(p)) throw new Error(`no plan: ${p.reason} | ${p.details.slice(0, 4).join(' | ')}`)
  return p
}
const idsOf = (parts: readonly CloningPart[]) => parts.map((p) => p.id)

/** The PCR line of a tube as the planners wrote it as text: "name: Primer 1 + Primer 2; name: Primer 3 + Primer 4". */
const pcrEntriesOfText = (plan: CloningPlan, tube: string): { name: string; forward: string; reverse: string }[] => {
  const line = plan.stages.flatMap((s) => s.reactions).find((r) => r.name === `${tube}: PCR`)
  if (!line) return []
  return line.text.split('; ').map((e) => {
    const at = e.lastIndexOf(': ')
    const [forward, reverse] = e.slice(at + 2).split(' + ')
    return { name: e.slice(0, at), forward, reverse }
  })
}

describe('a Gibson plan of five parts (one tube)', () => {
  const parts = ['A', 'B', 'C', 'D', 'E'].map((n, i) => part(n, 700 + i * 150, 31 + i))
  const plan = planOf(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
  const steps = tubeStepsOfPlan(plan, idsOf(parts))

  it('is one tube with five PCRs, the five parts as chips in construct order, closing into the circle the simulation made', () => {
    expect(steps).not.toBeNull()
    expect(steps).toHaveLength(1)
    const t = steps![0]
    expect(t.tube).toBe('Tube A')
    expect(t.pcrs).toBe(5)
    expect(t.annealed).toBe(0)
    expect(t.method).toBe('Gibson')
    expect(t.closed).toBe(true)
    expect(t.inputs).toEqual(['1', '2', '3', '4', '5'])
    expect(t.inputIsTube).toEqual([false, false, false, false, false])
    // a chip says its part by its tooltip
    expect(t.inputTitles).toEqual(parts.map((p) => p.name))
    expect(t.length).toBe(plan.verification.productLength)
  })

  it('has the words of the variant that was chosen: "5 PCRs, then Gibson assembly of the 5 products into a circle of N bp" and "Gibson, circle of N bp"', () => {
    const t = steps![0]
    expect(sentenceOfTube(t, false)).toBe(`5 PCRs, then Gibson assembly of the 5 products into a circle of ${formatNumber(t.length)} bp`)
    expect(productLabelOfTube(t)).toBe(`Gibson, circle of ${formatNumber(t.length)} bp`)
  })

  it('says the same as the line of the steps: the same five parts in the same order, each with the same two oligos', () => {
    const t = steps![0]
    const text = pcrEntriesOfText(plan, 'Tube A')
    expect(text).toHaveLength(5)
    expect(t.rows.map((r) => ({ name: r.name, forward: r.forward, reverse: r.reverse }))).toEqual(text)
    // the sizes are those of the PCRs table of the window (plan.amplicons), and the two oligos exist in the plan
    expect(t.rows.map((r) => r.length)).toEqual(plan.amplicons.map((a) => a.length))
    const names = new Set(plan.primers.map((p) => p.name))
    for (const r of t.rows) expect(names.has(r.forward) && names.has(r.reverse)).toBe(true)
  })

  it('names the reaction of the tube as the line of the steps does, and joins the molecules the line names', () => {
    const line = plan.stages.flatMap((s) => s.reactions).find((r) => r.name === 'Tube A: Gibson')!
    expect(line.text).toBe(`assemble ${steps![0].rows.map((r) => r.name).join(' + ')} into the circle`)
  })
})

describe('a Type IIS plan', () => {
  const parts = ['A', 'B', 'C', 'D'].map((n, i) => part(n, 600 + i * 100, 41 + i))

  it('one step: the enzyme is the method, and the sentence names it', () => {
    const plan = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const steps = tubeStepsOfPlan(plan, idsOf(parts))!
    expect(steps).toHaveLength(1)
    const t = steps[0]
    expect(t.kind).toBe('typeIIS')
    expect(t.pcrs).toBe(4)
    expect(t.closed).toBe(true)
    expect(t.inputs).toEqual(['1', '2', '3', '4'])
    expect(sentenceOfTube(t, false)).toBe(`4 PCRs, then ${t.method} digestion and ligation of the 4 products into a circle of ${formatNumber(t.length)} bp`)
    expect(productLabelOfTube(t)).toBe(`${t.method}, circle of ${formatNumber(t.length)} bp`)
    // the method is the enzyme of the tube as the line of the steps names it
    expect(plan.stages.flatMap((s) => s.reactions).some((r) => r.name === `Tube A: ${t.method}`)).toBe(true)
  })

  it('two steps: the linear products of the first tubes go into the closing tube as the letters of their tubes', () => {
    const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => part(n, 600 + i * 90, 51 + i))
    const plan = planOf(six, { chemistry: 'typeIIS', typeIIS: { stages: 'two-step' } })
    const steps = tubeStepsOfPlan(plan, idsOf(six))!
    expect(steps.length).toBeGreaterThanOrEqual(2)
    const last = steps[steps.length - 1]
    expect(last.closed).toBe(true)
    expect(steps.slice(0, -1).every((s) => !s.closed)).toBe(true)
    // each tube before the last makes a linear piece that the closing tube takes by the letter of its tube
    const letters = steps.slice(0, -1).map((s) => s.letter)
    expect(last.inputs.filter((x, i) => last.inputIsTube[i] && letters.includes(x)).length).toBeGreaterThanOrEqual(1)
    // the PCRs of all tubes together are the PCRs of the plan, once each
    expect(steps.reduce((n, s) => n + s.pcrs, 0)).toBe(plan.amplicons.filter((a) => !a.made).length)
    expect(sentenceOfTube(steps[0], true)).toMatch(/^Tube A: \d+ PCRs?, then .* digestion and ligation of the \d+ products into one linear product of [\d,]+ bp$/)
    expect(sentenceOfTube(last, true)).toMatch(/^Tube [A-Z]: .* into a circle of [\d,]+ bp$/)
  })
})

describe('a hybrid plan (Type IIS arcs joined by Gibson)', () => {
  const p = partsOfLength(600)
  const parts = [p('A', 21), p('B', 22), p('C', 23)]

  it('has the tube of the arc, which makes a linear piece, and the Gibson tube that takes it by its letter with the single part beside it', () => {
    const plan = planHybrid(parts)
    if (isFailure(plan)) throw new Error(plan.reason)
    const steps = tubeStepsOfPlan(plan, idsOf(parts))!
    expect(steps.map((s) => s.tube)).toEqual(['Tube A', 'Tube B'])
    expect(steps[0].kind).toBe('typeIIS')
    expect(steps[0].closed).toBe(false)
    expect(steps[1].kind).toBe('gibson')
    expect(steps[1].closed).toBe(true)
    expect(steps[1].inputs).toContain('A')
    expect(steps[1].inputIsTube).toContain(true)
    expect(steps[1].inputTitles[steps[1].inputs.indexOf('A')]).toBe('The product of Tube A')
    expect(sentenceOfTube(steps[1], true)).toMatch(/^Tube B: .*Gibson assembly of the 2 products into a circle of [\d,]+ bp$/)
  })
})

describe('parts that are not a PCR of their own', () => {
  it('an annealed duplex is a row of its tube and is counted apart: "4 PCRs and 1 annealed oligo pair", "the 5 parts"', () => {
    const duplex: CloningPart = { id: 'D1', name: 'Duplex', sequence: 'CAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGT'.slice(0, 60), madeBy: 'annealed' }
    const parts = [part('A', 600, 61), duplex, part('B', 700, 62), part('C', 650, 63), part('D', 620, 64)]
    const plan = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const t = tubeStepsOfPlan(plan, idsOf(parts))![0]
    expect(t.annealed).toBe(1)
    expect(t.pcrs).toBe(4)
    expect(t.inputs).toEqual(['1', '2', '3', '4', '5'])
    expect(t.rows.find((r) => r.annealed)?.chip).toBe('2')
    expect(sentenceOfTube(t, false)).toMatch(/^4 PCRs and 1 annealed oligo pair, then .* of the 5 products into a circle of [\d,]+ bp$/)
  })

  it('a short part that rides on the primer of its neighbour is not a chip of its own: the molecule shows the numbers of both ("2+3")', () => {
    const short = part('S', 30, 71)
    const parts = [part('A', 650, 72), short, part('B', 700, 73), part('C', 620, 74)]
    const plan = planOf(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
    const t = tubeStepsOfPlan(plan, idsOf(parts))![0]
    expect(t.pcrs).toBe(3)
    expect(t.inputs).toHaveLength(3)
    expect(t.inputs.some((c) => c.includes('+'))).toBe(true)
    // every part of the list is in a chip exactly once
    expect(t.inputs.join('+').split('+').map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4])
  })

  it('an overlap-extension part names its tiles in its row', () => {
    const source = part('Src', 3000, 81).sequence
    const x: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const parts = [part('A', 600, 82), x, part('B', 700, 83), part('C', 650, 84)]
    const plan = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const row = tubeStepsOfPlan(plan, idsOf(parts))![0].rows.find((r) => r.name === 'Cassette')!
    expect(row.tiles.length).toBeGreaterThanOrEqual(2)
    expect(plan.stages.flatMap((s) => s.reactions).find((r) => r.name === 'Tube A: PCR')!.text).toContain(row.tiles.join(' + '))
  })
})

describe('a plan the model cannot say for sure', () => {
  const parts = ['A', 'B', 'C'].map((n, i) => part(n, 600, 91 + i))
  const plan = planOf(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })

  it('answers null for a plan without the products of its reactions', () => {
    expect(tubeStepsOfPlan({ ...plan, products: [] }, idsOf(parts))).toBeNull()
  })

  it('answers null for a line of the steps that is none of the kinds the planners write, so that the lines are shown and nothing is left out', () => {
    const odd = { ...plan, stages: [...plan.stages, { stage: 3, reactions: [{ name: 'something else', text: 'a step the model does not know' }] }] }
    expect(tubeStepsOfPlan(odd, idsOf(parts))).toBeNull()
  })

  it('answers null for a tube of the steps that has no product, and for a part that is no part of the list', () => {
    const extra = { ...plan, stages: plan.stages.map((s) => ({ ...s, reactions: [...s.reactions, { name: 'Tube Z: PCR', text: 'x: Primer 1 + Primer 2' }] })) }
    expect(tubeStepsOfPlan(extra, idsOf(parts))).toBeNull()
    expect(tubeStepsOfPlan(plan, ['A', 'B'])).toBeNull()
  })

  it('answers null where a product holds a molecule that no PCR of its tube and no earlier tube made', () => {
    const broken = { ...plan, products: plan.products.map((p) => ({ ...p, inputs: ['ACGT', ...p.inputs.slice(1)] })) }
    expect(tubeStepsOfPlan(broken, idsOf(parts))).toBeNull()
  })
})
