// The body of the section "Steps" as the window draws it (issue #244, variant C of four drawn variants, 08.12.2026): one sentence and a line of labels (PCR 1, PCR 2 ...) per tube, and the list of lines of the steps as before where the plan has
// a shape the model cannot say for sure. The PCRs of a tube were behind a button of this section until 10.12.2026; they are the rows of the table of the PCRs at the foot of the window now (PcrSection.tsx, tested in
// theTableOfThePcrsHasTheTemplateAndOneButtonCopiesItForASpreadsheet.test.tsx), so this section has neither the button nor a row. A part is told by its label everywhere; its full name is the tooltip of the label and stands nowhere as text, and a click on
// a label asks for the part to be picked on the ring (pickRequest.ts). The real component is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first).
import { mount } from '../../workspace/headlessDomForComponentTests'
import { afterEach, describe, expect, it } from 'vitest'
import { click, everyNode, pageText } from '../../workspace/headlessDomNodesForComponentTests'
import PlanSteps from './PlanSteps'
import { usePickRequest } from './pickRequest'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { isFailure, type CloningPlan } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'

// five parts with the kind of names the window gives (a stretch taken from a file is named after the file and its range; spaces and apostrophes in them)
const NAMES = ['Module A_backbone_Gibson (1 .. 2108).dna 1-2503', "Module B_5'region_1000bp.dna 21-1020", "Alternative Module C_5'region_1000bp_marker.dna 1-911", "Module D_cassette_5'cds-term.dna 1-1004", 'Untitled sequence 1-4713']
const cloningParts = NAMES.map((n, i) => ({ ...part(`p${i + 1}`, 700 + i * 120, 11 + i), name: n }))
const planned = planCloning(cloningParts, { chemistry: 'gibson', gibson: { stages: 'single' } })
if (isFailure(planned)) throw new Error(planned.reason)
const plan: CloningPlan = planned
const list: AssemblyPart[] = cloningParts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: p.name }))
const LABELS = ['PCR 1', 'PCR 2', 'PCR 3', 'PCR 4', 'PCR 5']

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
  it('are ONE sentence and one line of labels, with no button for the PCRs, no row of them and no part named in full', async () => {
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
    // the PCRs are the table at the foot of the window: this section has no button for them (they were behind one until 10.12.2026) and no table
    expect(everyNode().filter((n) => n.tagName === 'BUTTON' && /^(Show|Hide) /.test(n.textContent))).toEqual([])
    expect(everyNode().filter((n) => n.tagName === 'TABLE')).toEqual([])
  })

  it('ask for the part to be picked when its label is clicked', async () => {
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
  })

  it('keep the list of the lines of the steps where the plan cannot be said for sure (nothing is left out)', async () => {
    mounted = await mount(<PlanSteps plan={{ ...plan, products: [] }} parts={list} />)
    const text = pageText()
    expect(text).toContain('Tube A: PCR: ')
    expect(text).toContain('assemble ')
    expect(text).toContain('into the circle')
  })
})
