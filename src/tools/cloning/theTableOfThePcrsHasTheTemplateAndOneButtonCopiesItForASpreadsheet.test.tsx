// The table of the PCRs at the foot of the Custom cloning window (his idea of 10.12.2026): per PCR its label, the forward and the reverse oligo, the template and the size of the product, and ONE button that copies the table to the clipboard for a
// spreadsheet. The rows are read by pcrTable.ts and drawn by PcrSection.tsx; the same rows are copied, so that the table and the sheet cannot say two things. Checked here against the plan itself, read by plain reading of `plan.amplicons` and `plan.primers`
// and not through the model that is tested. The real component is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first).
import { mount } from '../../workspace/headlessDomForComponentTests'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { click, everyNode, pageText, rowsOf, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import PcrSection from './PcrSection'
import { usePickRequest } from './pickRequest'
import { pcrCopyText, pcrRowsOfPlan } from './pcrTable'
import { oligosOfPlan } from './oligoListActions'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { templateLabel } from './cloningViewModel'
import { overlapExtensionStepText } from './overlapExtension'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import type { AssemblyPart } from './assemblyParts'

const NAMES = ['Module A_backbone_Gibson (1 .. 2108).dna 1-2503', "Module B_5'region_1000bp.dna 21-1020", "Alternative Module C_5'region_1000bp_marker.dna 1-911", "Module D_cassette_5'cds-term.dna 1-1020", 'Module E_promoter.dna 5-980']
const cloningParts = NAMES.map((n, i) => ({ ...part(`p${i + 1}`, 700 + i * 120, 11 + i), name: n }))
const planOf = (parts: CloningPart[], options: Parameters<typeof planCloning>[1]): CloningPlan => {
  const p = planCloning(parts, options)
  if (isFailure(p)) throw new Error(p.reason)
  return p
}
const listOf = (parts: readonly { id: string; name: string; sequence: string }[]): AssemblyPart[] => parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: p.name }))
const plan = planOf(cloningParts, { chemistry: 'gibson', gibson: { stages: 'single' } })
// each part of this list was taken from a stretch of a construct: it carries that construct as its template and its range as its source, which is what the table says it runs on
const SOURCES = cloningParts.map((p, i) => `Source construct ${i + 1}.gb ${i * 10 + 1}-${i * 10 + p.sequence.length}`)
const list: AssemblyPart[] = cloningParts.map((p, i) => ({ id: p.id, name: p.name, sequence: p.sequence, source: SOURCES[i], template: { sequence: p.sequence, circular: false, start: 0 } }))

let mounted: { unmount: () => Promise<void> } | null = null
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
})
const button = (label: string): ShimNode | undefined => everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent === label)

/** Shows the part a request asked to pick: what the parts column reads (pickRequest.ts). */
function Probe() {
  const request = usePickRequest()
  return <i>{request ? `${request.partId}#${request.seq}` : 'none'}</i>
}

describe('the rows of the table of the PCRs, read from the plan', () => {
  it('are one per PCR in the order of the plan: the label of the part, its two oligos, what it runs on and the size of its product', () => {
    const rows = pcrRowsOfPlan(plan, list)
    expect(rows).toHaveLength(plan.amplicons.length)
    expect(rows.map((r) => r.label)).toEqual(['PCR 1', 'PCR 2', 'PCR 3', 'PCR 4', 'PCR 5'])
    plan.amplicons.forEach((a, i) => {
      expect(rows[i].forward).toBe(a.primers[0])
      expect(rows[i].reverse).toBe(a.primers[1])
      expect(rows[i].length).toBe(a.length)
      expect(rows[i].name).toBe(a.name) // the tooltip of the label
      expect(rows[i].template).toBe(templateLabel(plan, list, a))
      expect(rows[i].checkable).toBe(true)
      expect(rows[i].note).toBe('')
      expect(rows[i].told).toBe(true)
      expect(rows[i].partId).toBe(cloningParts[i].id) // a click on the label picks this part
    })
  })

  it('say the source of the part with its range as the template, not the name of the product; a part without a template is its own', () => {
    expect(pcrRowsOfPlan(plan, list).map((r) => r.template)).toEqual(SOURCES)
    expect(pcrRowsOfPlan(plan, listOf(cloningParts)).map((r) => r.template)).toEqual(SOURCES.map(() => 'the part itself'))
  })

  it('an annealed duplex is "Part 2", no PCR: its template says so and there is no PCR check', () => {
    const duplex: CloningPart = { id: 'D1', name: 'Duplex', sequence: 'CAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGT'.slice(0, 60), madeBy: 'annealed' }
    const parts = [part('A', 600, 61), duplex, part('B', 700, 62), part('C', 650, 63), part('D', 620, 64)]
    const made = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const rows = pcrRowsOfPlan(made, listOf(parts))
    expect(rows.map((r) => r.label)).toEqual(['PCR 1', 'Part 2', 'PCR 3', 'PCR 4', 'PCR 5'])
    expect(rows[1].template).toBe('annealed oligos (no PCR)')
    expect(rows[1].checkable).toBe(false)
    expect(rows.filter((r) => r.checkable)).toHaveLength(4)
  })

  it('a part made by overlap extension says how it is run, in the words of the line of the steps, and the PCR of it can be checked', () => {
    const source = part('Src', 3000, 81).sequence
    const cassette: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const parts = [part('A', 600, 82), cassette, part('B', 700, 83), part('C', 650, 84)]
    const made = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const rows = pcrRowsOfPlan(made, listOf(parts))
    // the tiles are named by the line of the steps: "Cassette: Primer 3 + Primer 4 at working concentration with Primer 7 + ... diluted 1:100 (overlap extension)"
    const line = made.stages.flatMap((s) => s.reactions).find((r) => r.name === 'Tube A: PCR')!.text.split('; ').find((e) => e.startsWith('Cassette: '))!
    const tiles = /with (.*) diluted 1:100/.exec(line)![1].split(' + ')
    expect(tiles.length).toBeGreaterThanOrEqual(2)
    expect(rows[1].note).toBe(overlapExtensionStepText(tiles))
    expect(`${rows[1].forward} + ${rows[1].reverse}`).toBe(/^Cassette: (.*?) at working concentration/.exec(line)![1])
    expect(rows[1].template).toMatch(/^assembled from \d+ oligos$/)
    expect(rows[1].checkable).toBe(true)
    expect(rows.filter((r) => r.note)).toHaveLength(1)
  })

  it('a plan the steps cannot be read from keeps the name of the molecule as the label, without the part behind it', () => {
    const rows = pcrRowsOfPlan({ ...plan, products: [] }, list)
    expect(rows.map((r) => r.label)).toEqual(plan.amplicons.map((a) => a.name))
    expect(rows.every((r) => !r.told && r.partId === null)).toBe(true)
  })
})

describe('the text of the table for a spreadsheet', () => {
  const productName = 'Test product'
  const named = oligosOfPlan(plan, productName)

  it('is one line per PCR and six cells per line, separated by tabs: label, name, forward oligo, reverse oligo, template, size as a plain number', () => {
    const text = pcrCopyText(plan, pcrRowsOfPlan(plan, list), named)
    const lines = text.split('\n')
    expect(lines).toHaveLength(plan.amplicons.length)
    const nameOf = (sequence: string) => named.find((o) => o.sequence === sequence)!.name
    lines.forEach((l, i) => {
      const a = plan.amplicons[i]
      const cells = l.split('\t')
      expect(cells).toHaveLength(6)
      // the oligos by their bases: the forward oligo is the one the product starts with, the reverse oligo the one it ends with (reverse complemented)
      const forward = plan.primers.find((p) => p.name === a.primers[0] && p.direction === 'forward' && a.sequence.toUpperCase().startsWith(p.sequence.toUpperCase()))!
      const reverse = plan.primers.find((p) => p.name === a.primers[1] && p.direction === 'reverse')!
      expect(cells[0]).toBe(`PCR ${i + 1}`)
      expect(cells[1]).toBe(a.name)
      expect(cells[2]).toBe(nameOf(forward.sequence))
      expect(cells[3]).toBe(nameOf(reverse.sequence))
      expect(cells[4]).toBe(templateLabel(plan, list, a))
      expect(cells[5]).toBe(String(a.length)) // no thousands separator: the sheet reads it as a number
    })
  })

  it('names the oligos as the oligo tables will: the planners\' number carries the name of the product in front of it', () => {
    const text = pcrCopyText(plan, pcrRowsOfPlan(plan, list), named)
    expect(text).toContain(`${productName} Primer 1`)
    expect(text.split('\n')[0].split('\t')[2]).toMatch(/^Test product Primer \d+$/)
  })

  it('has no tab and no line break inside a cell', () => {
    const odd: CloningPlan = { ...plan, amplicons: plan.amplicons.map((a, i) => (i === 0 ? { ...a, name: 'Odd\tname\nof a part' } : a)) }
    const text = pcrCopyText(odd, pcrRowsOfPlan(odd, list), named)
    expect(text.split('\n')).toHaveLength(plan.amplicons.length)
    expect(text.split('\n')[0].split('\t')).toHaveLength(6)
    expect(text.split('\n')[0].split('\t')[1]).toBe('Odd name of a part')
  })
})

describe('the section PCRs as the window draws it', () => {
  const rows = pcrRowsOfPlan(plan, list)
  const section = (extra: Partial<Parameters<typeof PcrSection>[0]> = {}) => (
    <PcrSection rows={rows} lanes={[]} gelLength={0} onCheck={() => {}} onCopy={() => {}} {...extra} />
  )

  it('has the columns PCR, Forward primer, Reverse primer, Template and Product size, and a row per PCR with the label, never the name, as text', async () => {
    mounted = await mount(section())
    const head = everyNode().filter((n) => n.tagName === 'TH').map((n) => n.textContent)
    expect(head).toEqual(['PCR', 'Forward primer', 'Reverse primer', 'Template', 'Product size (bp)', ''])
    const body = rowsOf('PCR')
    expect(body).toHaveLength(5)
    body.forEach((cells, i) => {
      const a = plan.amplicons[i]
      expect(cells.slice(0, 5)).toEqual([`PCR ${i + 1}`, a.primers[0], a.primers[1], templateLabel(plan, list, a), a.length.toLocaleString('en-US')])
      expect(cells[5]).toBe('PCR check')
    })
    // the name of a part is the tooltip of its label and stands nowhere as text
    for (const name of NAMES) expect(pageText()).not.toContain(name)
    const labels = everyNode().filter((n) => n.tagName === 'BUTTON' && /^PCR \d$/.test(n.textContent))
    expect(labels.map((b) => b.attributes?.title)).toEqual(plan.amplicons.map((a) => a.name))
  })

  it('has the title with the number of PCRs and the button that copies the table', async () => {
    mounted = await mount(section())
    expect(pageText()).toMatch(/^PCRs5Copy table/)
    expect(button('Copy table')).toBeDefined()
    expect(button('Copy table')!.attributes?.title).toMatch(/clipboard.*spreadsheet/)
  })

  it('asks for the copy when its button is pressed, for the PCR check of a row, and for the part to be picked when a label is clicked', async () => {
    const onCopy = vi.fn()
    const onCheck = vi.fn()
    mounted = await mount(
      <>
        {section({ onCopy, onCheck })}
        <Probe />
      </>,
    )
    await click(button('Copy table')!)
    expect(onCopy).toHaveBeenCalledTimes(1)
    await click(everyNode().filter((n) => n.tagName === 'BUTTON' && n.textContent === 'PCR check')[2])
    expect(onCheck).toHaveBeenCalledWith(2)
    const probe = () => everyNode().find((n) => n.tagName === 'I')!.textContent
    expect(probe()).toBe('none')
    await click(button('PCR 4')!)
    expect(probe()).toMatch(/^p4#\d+$/)
  })

  it('draws the note of a part made by overlap extension in a row of its own under it, once, and no PCR check for an annealed duplex', async () => {
    const source = part('Src', 3000, 81).sequence
    const cassette: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const duplex: CloningPart = { id: 'D1', name: 'Duplex', sequence: 'CAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGTCAGT'.slice(0, 60), madeBy: 'annealed' }
    const parts = [part('A', 600, 82), cassette, duplex, part('B', 700, 83), part('C', 650, 84)]
    const made = planOf(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    const madeRows = pcrRowsOfPlan(made, listOf(parts))
    mounted = await mount(<PcrSection rows={madeRows} lanes={[]} gelLength={0} onCheck={() => {}} onCopy={() => {}} />)
    const body = rowsOf('PCR')
    const note = madeRows.find((r) => r.note)!.note
    expect(body.filter((c) => c.length === 1 && c[0] === note)).toHaveLength(1)
    expect(body.filter((c) => c.length > 1)).toHaveLength(5)
    expect(body.filter((c) => c.length > 1 && c[5] === 'PCR check')).toHaveLength(4)
    expect(body.find((c) => c[0] === 'Part 3')![3]).toBe('annealed oligos (no PCR)')
  })

  it('shows the gel of the products below the table when there are lanes, as it did', async () => {
    mounted = await mount(section({ lanes: plan.amplicons.map((a) => ({ label: a.name, fragments: [a.length] })), gelLength: Math.max(...plan.amplicons.map((a) => a.length)) }))
    expect(everyNode().some((n) => n.tagName === 'svg' || n.tagName === 'SVG')).toBe(true)
  })
})

describe('the window', () => {
  const result = readFileSync(new URL('./PlanResult.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('copies the rows it draws, under the names the oligos get in the oligo tables, and tells the clipboard when it is not there', () => {
    expect(result).toMatch(/pcrCopyText\(plan, pcrRows, named\)/)
    expect(result).toMatch(/<PcrSection\s+rows=\{pcrRows\}/)
    expect(result).toMatch(/onCopy=\{\(\) => void copyPcrTable\(\)\}/)
    expect(result).toContain("window.toastr?.warning('The clipboard is not available.', 'Custom cloning')")
  })

  it('has no second table of the PCRs and no PCR rows behind a button in the steps (nothing is said twice)', () => {
    expect(result).not.toMatch(/<th style=\{toolTh\}>Primers<\/th>/)
    expect(result).not.toContain('templateLabel(')
    const steps = readFileSync(new URL('./PlanSteps.tsx', import.meta.url), 'utf8')
    expect(steps).not.toMatch(/RowsTable|rowsLabelOfTube|Show |Hide /)
  })
})
