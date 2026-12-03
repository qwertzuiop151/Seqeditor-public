// One pot: the enzyme chosen for a junction (list "Enzyme that cuts this junction") has its release button for as long as it is chosen, also while the plan fails. Whole-app
// review stage 2, cui1-03: a choice that made the plan fail (an enzyme with a site in a part) left no junction to show, the row of the junction was only a spacer because it
// asked for a chosen overhang and not for a chosen enzyme, and so the button "Release the chosen enzyme" was never drawn: the choice could not be taken back (the only way
// out was to remove the part). A chosen overhang has always been shown and released in that state.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { JunctionCard } from './PartsColumn'
import { partsRingOf } from './partsRingModel'
import { junctionsByPart } from './cloningViewModel'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlan, Junction } from './cloningTypes'

const part = (id: string, name: string): AssemblyPart => ({ id, name, sequence: 'ACGT'.repeat(50), source: name })
const parts = [part('p1', 'P1'), part('p2', 'P2'), part('p3', 'P3')]

const junction = (afterPart: number, enzyme: string, sequence: string): Junction => ({
  index: afterPart,
  leftPart: `P${afterPart + 1}`,
  rightPart: `P${((afterPart + 1) % 3) + 1}`,
  kind: 'overhang',
  sequence,
  enzyme,
  stage: 1,
  start: 0,
  gc: 2,
  where: 'at the junction',
  afterPart,
  alternatives: [sequence, 'GCTT'],
})
// what the window reads of a plan: its junctions and the spans of its parts
const planWith = (...js: Junction[]) => ({ junctions: js, parts: [] }) as unknown as CloningPlan

// What the window shows for the junctions since the ring: a seam is offered for every junction the plan made and for every junction something is chosen at (an overhang, in One pot an enzyme); the card of that seam
// holds the controls. The cards of all the seams the ring offers are rendered here, one after the other.
type Props = { plan: CloningPlan | null; pins?: Record<string, string>; onePot?: { enzymes: string[]; pins: Record<string, string>; onPin: (partId: string, enzyme: string | null) => void } }
const seamsOf = ({ plan, pins = {}, onePot }: Props) => {
  const js = junctionsByPart(plan)
  return partsRingOf(
    parts.map((p) => ({ id: p.id, name: p.name, bp: p.sequence.length })),
    (i) => js.get(i),
    new Set(),
    (i) => pins[parts[i].id],
    (i) => onePot?.pins[parts[i].id],
  ).seams.filter((s) => s.kind !== 'none')
}
const render = (props: Props) => {
  const js = junctionsByPart(props.plan)
  return renderToStaticMarkup(
    createElement(
      'div',
      null,
      seamsOf(props).map((s) =>
        createElement(JunctionCard, {
          key: s.afterId,
          junction: js.get(s.afterIndex),
          left: parts[s.afterIndex].name,
          right: parts[(s.afterIndex + 1) % parts.length].name,
          pin: props.pins?.[parts[s.afterIndex].id],
          choosable: true,
          onPin: () => undefined,
          onePot: props.onePot ? { enzymes: props.onePot.enzymes, pin: props.onePot.pins[parts[s.afterIndex].id], onPin: () => undefined } : undefined,
        }),
      ),
    ),
  )
}
const count = (markup: string, label: string) => markup.split(`aria-label="${label}"`).length - 1
const onePot = (pins: Record<string, string>): Props['onePot'] => ({ enzymes: ['BsaI', 'SapI', 'BbsI'], pins, onPin: () => undefined })

describe('the junction card of a seam, One pot', () => {
  it('control, plan fine: a chosen enzyme is in its list, and the release button is there', () => {
    const markup = render({ plan: planWith(junction(0, 'SapI', 'AAGC'), junction(1, 'BsaI', 'CTTG')), onePot: onePot({ p1: 'SapI' }) })
    expect(count(markup, 'Enzyme that cuts this junction')).toBe(2)
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
  })

  it('plan failed: the junction of a chosen enzyme keeps its seam, with the release button on its card', () => {
    const markup = render({ plan: null, onePot: onePot({ p1: 'BsaI' }) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
    // the seam after P1 is offered, and no other junction has one
    expect(seamsOf({ plan: null, onePot: onePot({ p1: 'BsaI' }) }).map((x) => x.afterId)).toEqual(['p1'])
    expect(markup.split('aria-label="Junction: ').length - 1).toBe(1) // one card, the one of the seam after P1
  })

  it('plan failed: one seam and one release button for every chosen enzyme, none for a junction that has none', () => {
    const markup = render({ plan: null, onePot: onePot({ p1: 'BsaI', p3: 'SapI' }) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(2)
    expect(seamsOf({ plan: null, onePot: onePot({ p1: 'BsaI', p3: 'SapI' }) }).map((x) => x.afterId)).toEqual(['p1', 'p3'])
    expect(markup.split('aria-label="Junction: ').length - 1).toBe(2)
    expect(seamsOf({ plan: null, onePot: onePot({ p1: 'BsaI', p3: 'SapI' }) })[1].angle).toBe(2 * Math.PI) // after P3, the last part: its seam closes the circle at the top
  })

  it('plan failed: a chosen overhang and a chosen enzyme at one junction both have their button', () => {
    const markup = render({ plan: null, pins: { p1: 'AAGC' }, onePot: onePot({ p1: 'BsaI' }) })
    expect(count(markup, 'Release the chosen overhang')).toBe(1)
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
  })

  it('plan failed, nothing chosen: no seam is offered at all (control)', () => {
    const markup = render({ plan: null, onePot: onePot({}) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(0)
    expect(count(markup, 'Release the chosen overhang')).toBe(0)
    expect(count(markup, 'Enzyme that cuts this junction')).toBe(0)
    expect(seamsOf({ plan: null, onePot: onePot({}) })).toEqual([]) // no seam is offered, so there is no card
  })

  it('a method that is not One pot has no enzyme choice, and so no release button', () => {
    const markup = render({ plan: null, pins: { p1: 'AAGC' } })
    expect(count(markup, 'Release the chosen enzyme')).toBe(0)
    expect(count(markup, 'Release the chosen overhang')).toBe(1)
  })
})
