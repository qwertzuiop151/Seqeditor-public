// One pot: the enzyme chosen for a junction (list "Enzyme that cuts this junction") has its release button for as long as it is chosen, also while the plan fails. Whole-app
// review stage 2, cui1-03: a choice that made the plan fail (an enzyme with a site in a part) left no junction to show, the row of the junction was only a spacer because it
// asked for a chosen overhang and not for a chosen enzyme, and so the button "Release the chosen enzyme" was never drawn: the choice could not be taken back (the only way
// out was to remove the part). A chosen overhang has always been shown and released in that state.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import PartsColumn, { type PartsColumnProps } from './PartsColumn'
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

const render = (props: Partial<PartsColumnProps>) =>
  renderToStaticMarkup(
    createElement(PartsColumn, { parts, plan: null, pins: {}, onPin: () => undefined, overhangsChoosable: true, ...props }),
  )
const count = (markup: string, label: string) => markup.split(`aria-label="${label}"`).length - 1
const onePot = (pins: Record<string, string>): PartsColumnProps['onePot'] => ({ enzymes: ['BsaI', 'SapI', 'BbsI'], pins, onPin: () => undefined })

describe('the junction row of a part, One pot', () => {
  it('control, plan fine: a chosen enzyme is in its list, and the release button is there', () => {
    const markup = render({ plan: planWith(junction(0, 'SapI', 'AAGC'), junction(1, 'BsaI', 'CTTG')), onePot: onePot({ p1: 'SapI' }) })
    expect(count(markup, 'Enzyme that cuts this junction')).toBe(2)
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
  })

  it('plan failed: the junction of a chosen enzyme keeps its row, with the release button', () => {
    const markup = render({ plan: null, onePot: onePot({ p1: 'BsaI' }) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
    // the row of the junction after P1 (its arrow) is there, and no other junction has one
    expect(markup).toContain('↓')
    expect(markup).not.toContain('↺')
  })

  it('plan failed: one row and one release button for every chosen enzyme, none for a junction that has none', () => {
    const markup = render({ plan: null, onePot: onePot({ p1: 'BsaI', p3: 'SapI' }) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(2)
    expect(markup).toContain('↓') // after P1
    expect(markup).toContain('↺') // after P3, the last part: it closes the circle
  })

  it('plan failed: a chosen overhang and a chosen enzyme at one junction both have their button', () => {
    const markup = render({ plan: null, pins: { p1: 'AAGC' }, onePot: onePot({ p1: 'BsaI' }) })
    expect(count(markup, 'Release the chosen overhang')).toBe(1)
    expect(count(markup, 'Release the chosen enzyme')).toBe(1)
  })

  it('plan failed, nothing chosen: no junction row is drawn at all (control)', () => {
    const markup = render({ plan: null, onePot: onePot({}) })
    expect(count(markup, 'Release the chosen enzyme')).toBe(0)
    expect(count(markup, 'Release the chosen overhang')).toBe(0)
    expect(count(markup, 'Enzyme that cuts this junction')).toBe(0)
    expect(markup).not.toContain('↓')
    expect(markup).not.toContain('↺')
  })

  it('a method that is not One pot has no enzyme choice, and so no release button', () => {
    const markup = render({ plan: null, pins: { p1: 'AAGC' } })
    expect(count(markup, 'Release the chosen enzyme')).toBe(0)
    expect(count(markup, 'Release the chosen overhang')).toBe(1)
  })
})
