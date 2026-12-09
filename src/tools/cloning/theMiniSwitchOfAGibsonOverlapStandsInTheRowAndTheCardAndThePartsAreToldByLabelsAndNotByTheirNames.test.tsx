// The mini switch of a Gibson junction (issue #241) and the labels of the parts (PCR 1, PCR 2 ...), mounted as the window draws them on the DOM stand-in (workspace/headlessDomForComponentTests.ts):
// the title of a junction row and the heading of a junction card tell the parts by their labels and keep the full names as tooltips; a click on a label picks the part; the switch "Overlap on PCR 1 | PCR 2"
// stands in the title of every Gibson overlap row and in the card of the junction, shows the side the plan chose, offers only the sides the plan can make, and hands its choice and its release to the window by
// the id of the part the junction follows; nothing of the switch is drawn for a Type IIS plan.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { click, dom, everyNode, pageText, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { resetAssemblyPartsCache, type AssemblyPart } from './assemblyParts'
import JunctionLines from './JunctionLines'
import PartsColumn, { JunctionCard } from './PartsColumn'
import { bindingLengths } from './cloningViewModel'
import { requestPickPart, usePickRequest } from './pickRequest'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart, type CloningPlan, type Junction } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

vi.mock('../../enzymes/EmbeddedSequenceView', () => ({ default: () => null }))

// names of the kind the window gives a part taken from a file: long, with spaces, dots, brackets and apostrophes
const NAMES = ['Module5.1_pDC144_Gibson (1 .. 2108).dna 1-2503', "Module1_NtMitoEx_5'nad7_1000kb.dna 21-1020", 'Alternative Module C_marker.dna 1-911', 'Untitled sequence 1-4713']
const input: CloningPart[] = NAMES.map((name, i) => ({ id: `p${i + 1}`, name, sequence: randomDna(900 - 60 * i, 3 + i, ALL_SITES) }))
const parts = input.map((p) => ({ id: p.id, name: p.name }))
const assemblyParts: AssemblyPart[] = input.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, source: 'x' }))

const planOf = (chemistry: 'gibson' | 'typeIIS'): CloningPlan => {
  const plan = planCloning(input, chemistry === 'gibson' ? { chemistry, gibson: { stages: 'single' } } : { chemistry, typeIIS: { enzymes: ['SapI'] } })
  if (isFailure(plan)) throw new Error(plan.reason)
  return plan
}
const gibson = planOf('gibson')
const typeIIS = planOf('typeIIS')

/** Shows the part a request asked to pick: what the parts column reads (pickRequest.ts). */
function Probe() {
  const request = usePickRequest()
  return <i>{request ? `${request.partId}#${request.seq}` : 'none'}</i>
}
const probe = () => everyNode().find((n) => n.tagName === 'I')!.textContent

const is = (n: ShimNode, tag: string, key: string, value: string) => n.tagName === tag && n.attributes?.[key] === value
const switches = (root: ShimNode = dom.document.body) => everyNode(root).filter((n) => n.attributes?.role === 'radiogroup' && n.attributes?.['aria-label'] === 'Amplicon that carries the overlap')
const radios = (group: ShimNode) => everyNode(group).filter((n) => n.attributes?.role === 'radio')
/** The title line of each junction row: the node that holds a switch. */
const titleLines = () => everyNode().filter((n) => n.childNodes.some((c) => switches(c).length > 0 && c.attributes?.role === 'radiogroup'))
/** The label buttons of a node: the buttons that carry the full name of a part as their tooltip. */
const labelButtons = (root: ShimNode) => everyNode(root).filter((n) => n.tagName === 'BUTTON' && NAMES.includes(n.attributes?.title ?? ''))
const pressed = (group: ShimNode) => radios(group).find((r) => r.attributes?.['aria-checked'] === 'true')!.textContent
const labelOfIndex = (i: number) => `PCR ${i + 1}`
const sideOf = (plan: CloningPlan, afterPart: number) => plan.junctions.find((j) => j.afterPart === afterPart)!.overlapOn!

let mounted: { unmount: () => Promise<void> } | null = null
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {})
})

interface LinesProps {
  plan?: CloningPlan
  overlapPins?: Record<string, string>
  onOverlapSide?: (partId: string, side: 'left' | 'right' | null) => void
  overlapChoosable?: boolean
}
const showLines = async ({ plan = gibson, overlapPins, onOverlapSide = () => undefined, overlapChoosable = true }: LinesProps = {}) => {
  mounted = await mount(
    <>
      <JunctionLines plan={plan} binding={bindingLengths(plan, planTemplates(plan, input))} listNames={new Map()} onRenamePrimer={() => undefined} parts={parts} overlapPins={overlapPins} onOverlapSide={onOverlapSide} overlapChoosable={overlapChoosable} />
      <Probe />
    </>,
  )
}

describe('the junction rows of a Gibson plan of four parts with long names', () => {
  it('tell the parts of every junction by their labels, with the full name as the tooltip of a label, and show no name as text', async () => {
    await showLines()
    for (const name of NAMES) expect(pageText()).not.toContain(name)
    const lines = titleLines()
    expect(lines).toHaveLength(4)
    const pairs = lines.map((line) => labelButtons(line).map((b) => b.textContent))
    expect(pairs.map((p) => p.join(' | ')).sort()).toEqual(['PCR 1 | PCR 2', 'PCR 2 | PCR 3', 'PCR 3 | PCR 4', 'PCR 4 | PCR 1'])
    for (const line of lines) {
      const [left, right] = labelButtons(line)
      const i = Number(left.textContent.slice(4)) - 1
      expect(left.attributes?.title).toBe(NAMES[i])
      expect(right.attributes?.title).toBe(NAMES[(i + 1) % 4])
      expect(left.attributes?.['aria-label']).toBe(`${labelOfIndex(i)}: ${NAMES[i]}`)
    }
  })

  it('carry a switch whose two sides are labelled by the two parts, with the side the plan chose pressed', async () => {
    await showLines()
    const groups = switches()
    expect(groups).toHaveLength(4)
    for (const line of titleLines()) {
      const group = switches(line)[0]
      const [left, right] = labelButtons(line).map((b) => b.textContent)
      expect(radios(group).map((r) => r.textContent)).toEqual([left, right])
      const i = Number(left.slice(4)) - 1
      expect(pressed(group)).toBe(sideOf(gibson, i) === 'left' ? left : right)
    }
    expect(pageText()).toContain('Overlap on')
  })

  it('hand the window the part the junction follows and the side that was chosen; the side that is pressed is not a choice', async () => {
    const chosen: [string, string | null][] = []
    await showLines({ onOverlapSide: (partId, side) => void chosen.push([partId, side]) })
    const line = titleLines().find((l) => labelButtons(l)[0].textContent === 'PCR 2')!
    const group = switches(line)[0]
    const [left, right] = radios(group)
    const plansSide = sideOf(gibson, 1)
    await click(plansSide === 'left' ? left : right)
    expect(chosen).toEqual([]) // the pressed side: nothing to choose
    await click(plansSide === 'left' ? right : left)
    expect(chosen).toEqual([['p2', plansSide === 'left' ? 'right' : 'left']])
  })

  it('show the release of a chosen side in that row only, and the release hands the window null', async () => {
    const chosen: [string, string | null][] = []
    await showLines({ overlapPins: { p3: 'right' }, onOverlapSide: (partId, side) => void chosen.push([partId, side]) })
    const releases = everyNode().filter((n) => is(n, 'BUTTON', 'aria-label', 'Release the chosen overlap side'))
    expect(releases).toHaveLength(1)
    const line = titleLines().find((l) => everyNode(l).includes(releases[0]))!
    expect(labelButtons(line)[0].textContent).toBe('PCR 3')
    await click(releases[0])
    expect(chosen).toEqual([['p3', null]])
  })

  it('draw no release where nothing is chosen', async () => {
    await showLines()
    expect(everyNode().filter((n) => is(n, 'BUTTON', 'aria-label', 'Release the chosen overlap side'))).toEqual([])
  })

  it('offer only the sides the plan can make: the other side is disabled and a click on it chooses nothing', async () => {
    const j = gibson.junctions.find((x) => x.afterPart === 1)!
    const only = j.overlapOn!
    const narrowed: CloningPlan = { ...gibson, junctions: gibson.junctions.map((x) => (x === j ? { ...x, canBeOn: [only] } : x)) }
    const chosen: [string, string | null][] = []
    await showLines({ plan: narrowed, onOverlapSide: (partId, side) => void chosen.push([partId, side]) })
    const line = titleLines().find((l) => labelButtons(l)[0].textContent === 'PCR 2')!
    const [left, right] = radios(switches(line)[0])
    const other = only === 'left' ? right : left
    expect(other.attributes?.disabled).toBeDefined()
    expect((only === 'left' ? left : right).attributes?.disabled).toBeUndefined()
    await click(other)
    expect(chosen).toEqual([])
  })

  it('ask the window to pick a part when its label is clicked', async () => {
    await showLines()
    expect(probe()).toBe('none')
    const line = titleLines().find((l) => labelButtons(l)[1].textContent === 'PCR 3')!
    await click(labelButtons(line)[1])
    expect(probe()).toMatch(/^p3#\d+$/)
  })
})

describe('the junction rows of a Type IIS plan', () => {
  it('tell the parts by labels as well, and draw no switch: the overlap is a Gibson matter', async () => {
    await showLines({ plan: typeIIS, overlapChoosable: false })
    for (const name of NAMES) expect(pageText()).not.toContain(name)
    expect(switches()).toEqual([])
    const labelled = everyNode().filter((n) => n.tagName === 'BUTTON' && NAMES.includes(n.attributes?.title ?? ''))
    expect(labelled.length).toBe(8)
  })

  it('draw no switch for a Gibson plan either where the window does not offer it (overlapChoosable off)', async () => {
    await showLines({ overlapChoosable: false })
    expect(switches()).toEqual([])
  })
})

describe('the card of a junction', () => {
  const junctionAfter = (plan: CloningPlan, i: number): Junction => plan.junctions.find((j) => j.afterPart === i)!
  const card = (props: Partial<Parameters<typeof JunctionCard>[0]> = {}) =>
    createElement(JunctionCard, {
      junction: junctionAfter(gibson, 1),
      left: NAMES[1],
      right: NAMES[2],
      leftLabel: 'PCR 2',
      rightLabel: 'PCR 3',
      pin: undefined,
      choosable: false,
      onPin: () => undefined,
      names: [],
      ...props,
    })

  it('names the two parts by their labels in its heading, keeps the names in the tooltips and the accessible name, and tells its note by the labels', () => {
    const labelled = input.map((p, i) => ({ id: p.id, name: p.name, label: labelOfIndex(i) }))
    const j = junctionAfter(gibson, 1)
    const markup = renderToStaticMarkup(card({ names: labelled }))
    expect(markup).toContain('>PCR 2</button>')
    expect(markup).toContain('>PCR 3</button>')
    expect(markup).toContain(`title="${NAMES[1].replace(/'/g, '&#x27;')}"`)
    expect(markup).toContain('aria-label="Junction: ')
    // the note of the junction ("last 20 bases of <name>, carried by ...") is told by labels: no name of a part stands as text
    expect(j.where).toContain(NAMES[1].includes(j.leftPart) ? j.leftPart : NAMES[1])
    const text = markup.replace(/<[^>]*>/g, '')
    for (const name of NAMES) expect(text).not.toContain(name.replace(/'/g, '&#x27;'))
    expect(text).toMatch(/bases of PCR \d/)
  })

  it('carries the switch of the overlap in its controls, for an overlap junction only', () => {
    const j = junctionAfter(gibson, 1)
    const withSwitch = renderToStaticMarkup(card({ overlap: { chosen: undefined, onChoose: () => undefined } }))
    expect(withSwitch).toContain('aria-label="Amplicon that carries the overlap"')
    expect(withSwitch).toContain('Overlap on')
    const radiosMarkup = withSwitch.match(/role="radio"[^>]*aria-checked="(true|false)"[^>]*>PCR \d/g) ?? []
    expect(radiosMarkup).toHaveLength(2)
    expect(withSwitch).toContain(`role="radio" aria-checked="true"`)
    expect(j.overlapOn).toBeDefined()
    const typeIISJunction = typeIIS.junctions.find((x) => x.afterPart === 1)!
    const none = renderToStaticMarkup(card({ junction: typeIISJunction, overlap: { chosen: undefined, onChoose: () => undefined } }))
    expect(none).not.toContain('Amplicon that carries the overlap')
  })

  it('keeps the release of a chosen side where the plan failed and left no junction to show', () => {
    const chosen = renderToStaticMarkup(card({ junction: undefined, overlap: { chosen: 'right', onChoose: () => undefined } }))
    expect(chosen).toContain('aria-label="Release the chosen overlap side"')
    expect(chosen).toContain('Overlap on')
    const nothing = renderToStaticMarkup(card({ junction: undefined, overlap: { chosen: undefined, onChoose: () => undefined } }))
    expect(nothing).not.toContain('Overlap on')
  })

  it('hands the click on a label to the window, with the side of the label', async () => {
    const picked: string[] = []
    mounted = await mount(card({ onPickPart: (side: 'left' | 'right') => void picked.push(side) }))
    const buttons = everyNode().filter((n) => n.tagName === 'BUTTON' && (n.attributes?.title === NAMES[1] || n.attributes?.title === NAMES[2]))
    await click(buttons.find((b) => b.attributes?.title === NAMES[2])!)
    await click(buttons.find((b) => b.attributes?.title === NAMES[1])!)
    expect(picked).toEqual(['right', 'left'])
  })
})

describe('the parts column', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    resetAssemblyPartsCache()
  })
  const showColumn = async () => {
    const chosen: [string, string | null][] = []
    mounted = await mount(
      <PartsColumn parts={assemblyParts} plan={gibson} pins={{}} onPin={() => undefined} overhangsChoosable={false} chemistry="gibson" overlapChoosable overlapPins={{}} onOverlapSide={(partId, side) => void chosen.push([partId, side])} />,
    )
    return chosen
  }
  const cardOf = (prefix: string) => everyNode().find((n) => n.attributes?.role === 'group' && (n.attributes?.['aria-label'] ?? '').startsWith(prefix))
  const seam = (index: number) => everyNode().find((n) => n.attributes?.role === 'button' && (n.attributes?.['aria-label'] ?? '').startsWith(`Junction after ${NAMES[index]}`))!

  it('shows the card of a junction with the labels, the note told by labels and the switch, and a click on a label brings up the card of that part', async () => {
    const chosen = await showColumn()
    await settled(() => void dom.fire(seam(1), 'keydown', { key: 'Enter' }))
    const junctionCard = cardOf('Junction:')!
    expect(junctionCard).toBeTruthy()
    expect(switches(junctionCard)).toHaveLength(1)
    expect(labelButtons(junctionCard).map((b) => b.textContent)).toEqual(['PCR 2', 'PCR 3'])
    for (const name of NAMES) expect(junctionCard.textContent).not.toContain(name)
    // the switch of the card reaches the window with the id of the part the junction follows
    const [left, right] = radios(switches(junctionCard)[0])
    await click(sideOf(gibson, 1) === 'left' ? right : left)
    expect(chosen).toEqual([['p2', sideOf(gibson, 1) === 'left' ? 'right' : 'left']])
    // a click on the label of the second part: the card of that part, the detail window with its name
    await click(labelButtons(junctionCard)[1])
    expect(cardOf('Junction:')).toBeUndefined()
    expect(cardOf('Part 3:')).toBeTruthy()
  })

  it('picks a part for a request from anywhere in the window (a label in a junction row or in the steps), and only a part of this list', async () => {
    await showColumn()
    expect(cardOf('Part 1:')).toBeTruthy() // the first part is shown until another is picked
    await settled(() => requestPickPart('p4'))
    expect(cardOf('Part 4:')).toBeTruthy()
    await settled(() => requestPickPart('p-of-another-window'))
    expect(cardOf('Part 4:')).toBeTruthy() // a part this list does not hold changes nothing
    await settled(() => requestPickPart('p2'))
    expect(cardOf('Part 2:')).toBeTruthy()
  })

  it('numbers the card of a part as PCR n, with the name in the field of its name', async () => {
    await showColumn()
    expect(everyNode().some((n) => n.tagName === 'SPAN' && n.textContent === 'PCR 1')).toBe(true)
    const name = everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === 'Name of part 1')!
    expect(name.value).toBe(NAMES[0])
  })
})
