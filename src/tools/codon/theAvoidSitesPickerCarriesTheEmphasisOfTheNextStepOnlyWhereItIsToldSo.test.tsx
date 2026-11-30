// A project rule: where the next step of a window is a field, that field carries the emphasis of the next step (ui/nextStepField.tsx). The picker of the sites is that field in the Silent mutations window and
// is shared with two windows where it is no required step (the avoid list of the Codon window is a standing preference, and the Random sequence window): so the emphasis is a prop the CALLER sets, and a picker
// that is not told is exactly what it was. The REAL picker is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts).
import { mount } from '../../workspace/headlessDomForComponentTests'
import { afterEach, describe, expect, it } from 'vitest'
import type { ComponentProps } from 'react'
import AvoidSitesPicker from './AvoidSitesPicker'
import { everyNode } from '../../workspace/headlessDomNodesForComponentTests'

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (props: Partial<ComponentProps<typeof AvoidSitesPicker>> = {}) =>
  void mounted.push(await mount(<AvoidSitesPicker value={[]} onChange={() => {}} label="Sites to remove (3 present)" inline {...props} />))

const field = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.placeholder === 'Enzyme name or DNA motif')!
/** The classes of the element the field sits in: the wrapper that ui/nextStepField.tsx styles. */
const wrapperClasses = () => (field().parentNode?.attributes?.class ?? '').split(' ').filter(Boolean)
const label = () => everyNode().find((n) => n.tagName === 'SPAN' && n.textContent === 'Sites to remove (3 present)')!
const labelStyle = () => (label() as unknown as { style: Record<string, unknown> }).style

describe('the picker of the sites', () => {
  it('is the field that is the next step where it is told so: its wrapper carries the classes of that field and its label is read at normal size and weight', async () => {
    await show({ isNext: true })
    expect(wrapperClasses()).toEqual(['app-next-field', 'is-next'])
    expect(labelStyle()).toMatchObject({ fontSize: '13px', fontWeight: '600' })
  })

  it('is the same field without the emphasis where it is told it is not the next step: the wrapper of the field, no `is-next`, the small label', async () => {
    await show({ isNext: false })
    expect(wrapperClasses()).toEqual(['app-next-field'])
    expect(labelStyle()).toMatchObject({ fontSize: '11px' })
  })

  it('is what it was where it is not told (the avoid list of the Codon window, the Random sequence window): no wrapper class, the small grey label', async () => {
    await show()
    expect(wrapperClasses()).toEqual([])
    expect(labelStyle()).toMatchObject({ fontSize: '11px', opacity: '0.6' })
  })

  it('is told the same in the stacked form (the default form of the picker): the field is emphasised, the label too', async () => {
    await show({ isNext: true, inline: false, label: 'Sites to remove (3 present)' })
    expect(wrapperClasses()).toEqual(['app-next-field', 'is-next'])
    expect(labelStyle()).toMatchObject({ fontSize: '13px' })
  })
})

