// The body of the section "Steps" as the window draws it (issue #244, variant C of four drawn variants, 08.12.2026): one sentence and a line of labels (PCR 1, PCR 2 ...) per tube, the PCRs of the tube behind a button,
// and the list of lines of the steps as before where the plan has a shape the model cannot say for sure. A part is told by its label everywhere; its full name is the tooltip of the label and stands nowhere as text,
// and a click on a label asks for the part to be picked on the ring (pickRequest.ts). The real component is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first).
import { mount } from '../../workspace/headlessDomForComponentTests'
import { afterEach, describe, expect, it } from 'vitest'
import { click, everyNode, pageText, rowsOf, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import PlanSteps from './PlanSteps'
import { usePickRequest } from './pickRequest'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'
import { overlapExtensionStepText } from './overlapExtension'

// five parts with the kind of names the window gives (a stretch taken from a file is named after the file and its range; spaces and apostrophes in them)
const NAMES = ['Module A_backbone_Gibson (1 .. 2108).dna 1-2503', "Module B_5'region_1000bp.dna 21-1020", "Alternative Module C_5'region_1000bp_marker.dna 1-911", "Module D_cassette_5'cds-term.dna 1-1004", 'Untitled sequence 1-4713']
const cloningParts = NAMES.map((n, i) => ({ ...part(`p${i + 1}`, 700 + i * 120, 11 + i), name: n }))
const planned = planCloning(cloningParts, { chemistry: 'gibson', gibson: { stages: 'single' } })
if (isFailure(planned)) throw new Error(planned.reason)
const plan: CloningPlan = planned
const list: AssemblyPart[] = cloningParts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: p.name }))
const LABELS = ['PCR 1', 'PCR 2', 'PCR 3', 'PCR 4', 'PCR 5']

const button = (label: string): ShimNode | undefined => everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent === label)

let mounted: { unmount: () => Promise<void> } | null = null
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
})

/** Shows the part a request asked to pick: what the parts column reads (pickRequest.ts). */
function Probe() {
  const request = usePickRequest()
  return <i>{request ? `${request.partId}#${request.seq}` : 'none'}</i>
}

describe('the steps of a plan of five parts as the window draws them', () => {
  it('are ONE sentence and one line of labels, with the PCRs behind a button and no part named in full', async () => {
    mounted = await mount(<PlanSteps plan={plan} parts={list} />)
    const text = pageText()
    expect(text).toContain(`5 PCRs, then Gibson assembly of the 5 products into a circle of ${plan.verification.productLength!.toLocaleString('en-US')} bp`)
    expect(text).toContain(`Gibson, circle of ${plan.verification.productLength!.toLocaleString('en-US')} bp`)
    const group = everyNode().find((n) => n.attributes?.['aria-label'] === 'Products joined in Tube A')!
    expect(group.textContent.split('→')[0]).toBe(LABELS.join('+')) // the labels and their plus signs, up to the arrow
    // the name of a part is the tooltip of its label, never text; no primer and no "assemble ... into the circle" yet
    const labelButtons = everyNode(group).filter((n) => n.tagName === 'BUTTON')
    expect(labelButtons.map((b) => b.attributes?.title)).toEqual(NAMES)
    for (const name of NAMES) expect(text).not.toContain(name)
    expect(text).not.toContain('Primer')
    expect(text).not.toContain('into the circle')
    expect(button('Show the 5 PCRs')).toBeDefined()
    expect(button('Show the 5 PCRs')!.attributes?.['aria-expanded']).toBe('false')
    expect(rowsOf('PCR')).toEqual([])
  })

  it('show the five rows after the button is pressed, each PCR by its label with its two primers and its product size, and hide them again', async () => {
    mounted = await mount(<PlanSteps plan={plan} parts={list} />)
    await click(button('Show the 5 PCRs')!)
    expect(button('Hide the 5 PCRs')).toBeDefined()
    expect(button('Hide the 5 PCRs')!.attributes?.['aria-expanded']).toBe('true')
    const rows = rowsOf('PCR')
    expect(rows).toHaveLength(5)
    expect(rows.map((r) => r[0])).toEqual(LABELS)
    // the two oligos and the size of each PCR are those of the plan (plain reading of plan.amplicons)
    expect(rows.map((r) => [r[1], r[2]])).toEqual(plan.amplicons.map((a) => [a.primers[0], a.primers[1]]))
    expect(rows.map((r) => r[3])).toEqual(plan.amplicons.map((a) => `${a.length.toLocaleString('en-US')} bp`))
    for (const name of NAMES) expect(pageText()).not.toContain(name)
    await click(button('Hide the 5 PCRs')!)
    expect(rowsOf('PCR')).toEqual([])
    expect(button('Show the 5 PCRs')).toBeDefined()
  })

  it('ask for the part to be picked when its label is clicked, in the line of labels and in the table', async () => {
    mounted = await mount(
      <>
        <PlanSteps plan={plan} parts={list} />
        <Probe />
      </>,
    )
    const probe = () => everyNode().find((n) => n.tagName === 'I')!.textContent
    expect(probe()).toBe('none')
    const group = everyNode().find((n) => n.attributes?.['aria-label'] === 'Products joined in Tube A')!
    await click(everyNode(group).find((n) => n.tagName === 'BUTTON' && n.textContent === 'PCR 3')!)
    expect(probe()).toMatch(/^p3#\d+$/)
    await click(button('Show the 5 PCRs')!)
    const table = everyNode().find((n) => n.tagName === 'TABLE')!
    await click(everyNode(table).find((n) => n.tagName === 'BUTTON' && n.textContent === 'PCR 5')!)
    expect(probe()).toMatch(/^p5#\d+$/)
  })

  it('keep the list of the lines of the steps where the plan cannot be said for sure (nothing is left out)', async () => {
    mounted = await mount(<PlanSteps plan={{ ...plan, products: [] }} parts={list} />)
    const text = pageText()
    expect(text).toContain('Tube A: PCR: ')
    expect(text).toContain('assemble ')
    expect(text).toContain('into the circle')
    expect(button('Show the 5 PCRs')).toBeUndefined()
  })
})

describe('the parts that no PCR of their own makes, in the rows of their tube', () => {
  const listOf = (parts: readonly { id: string; name: string; sequence: string }[]): AssemblyPart[] => parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: p.name }))

  it('an overlap-extension part says it in the words of the protocol, under its label, once, and the line of the steps says it in the same words', async () => {
    const source = part('Src', 3000, 81).sequence
    const cassette: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const parts = [part('A', 600, 82), cassette, part('B', 700, 83), part('C', 650, 84)]
    const made = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(made)) throw new Error(made.reason)
    mounted = await mount(<PlanSteps plan={made} parts={listOf(parts)} />)
    await click(button('Show the 4 PCRs')!)
    const rows = rowsOf('PCR')
    const row = rows.find((r) => r[0] === 'PCR 2')!
    // the tiles are named by the line of the steps: "Cassette: Primer 3 + Primer 4 at working concentration with Primer 7 + ... diluted 1:100 (overlap extension)"
    const line = made.stages.flatMap((s) => s.reactions).find((r) => r.name === 'Tube A: PCR')!.text.split('; ').find((e) => e.startsWith('Cassette: '))!
    const tiles = /with (.*) diluted 1:100/.exec(line)![1].split(' + ')
    expect(tiles.length).toBeGreaterThanOrEqual(2)
    expect(line.endsWith(overlapExtensionStepText(tiles))).toBe(true)
    expect(`${row[1]} + ${row[2]}`).toBe(/^Cassette: (.*?) at working concentration/.exec(line)![1])
    // the note stands in a row of its own under the row of the PCR, once
    expect(rows.filter((r) => r.length === 1 && r[0] === overlapExtensionStepText(tiles))).toHaveLength(1)
    expect(rows.filter((r) => r[0] === 'PCR 2')).toHaveLength(1)
    expect(pageText()).not.toContain('Cassette')
  })

  it('an annealed duplex is no PCR: the sentence counts it apart, it is "Part 2" and not "PCR 2", and its row says so', async () => {
    const duplex: CloningPart = { id: 'D1', name: 'Duplex', sequence: 'CAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGT'.slice(0, 60), madeBy: 'annealed' }
    const parts = [part('A', 600, 61), duplex, part('B', 700, 62), part('C', 650, 63), part('D', 620, 64)]
    const made = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(made)) throw new Error(made.reason)
    mounted = await mount(<PlanSteps plan={made} parts={listOf(parts)} />)
    expect(pageText()).toMatch(/4 PCRs and 1 annealed oligo pair, then .* of the 5 products into a circle of [\d,]+ bp/)
    expect(button('Show the 5 parts')).toBeDefined()
    await click(button('Show the 5 parts')!)
    const rows = rowsOf('PCR')
    expect(rows.map((r) => r[0]).filter((x) => /^(PCR|Part) \d$/.test(x))).toEqual(['PCR 1', 'Part 2', 'PCR 3', 'PCR 4', 'PCR 5'])
    expect(rows.filter((r) => r.length === 1 && r[0] === 'annealed oligos (no PCR)')).toHaveLength(1)
  })
})
