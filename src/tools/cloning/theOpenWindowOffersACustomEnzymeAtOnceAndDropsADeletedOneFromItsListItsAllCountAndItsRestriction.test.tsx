// Why this test exists (review of the tests, layer D, finding clt2-18): the enzyme list of an open Custom cloning window was read once, when the window opened (the rows of the chooser and
// the candidates that "All (n)" stands for), so a Type IIS enzyme the user made in the enzyme manager, or took away, while the window was open changed nothing until the window was closed
// and opened again. The catalogue rule "The ENZYME SET a view draws from: subscribe, never read once" holds for this window like for the Digest window (manualDigestFollowsEnzymeSet.test.tsx).
// The real CloningView is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first). Replaced are what needs the application around it: the oligo tables
// (an empty set), the right column, the badge, and the chooser widget (it needs the stylesheets of the application): the stand-in shows the rows and the chips it was handed and keeps its onChange,
// which is how a choice of the user reaches the window.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from '../../enzymes/localStorageMock'
import { buildEnzyme } from '../../enzymes/enzymeData'
import { CUSTOM_ENZYMES_KEY, mergeCustomEnzymes } from '../../enzymes/enzymeStorage'
import { ENZYMES_CHANGED_EVENT } from '../../enzymes/enzymeEvents'
import CloningView from './CloningView'

interface ComboProps {
  options: { name: string; aliases?: string[] }[]
  value: string[]
  onChange: (next: string[]) => void
}
const chooser = vi.hoisted(() => ({ props: null as unknown }))
vi.mock('../../io/useOligoTables', () => {
  const tables = { merged: { oligos: [] } }
  return { useOligoTables: () => tables }
})
vi.mock('./PlanResult', () => ({ default: () => null }))
vi.mock('../../ui/WipBadge', () => ({ default: () => null }))
vi.mock('../../enzymes/EnzymeCombobox', () => ({
  default: (props: ComboProps) => {
    chooser.props = props
    return <div>{`rows[${props.options.map((o) => o.name).join(',')}] chips[${props.value.join(',')}]`}</div>
  },
}))

const dom = shim as { document: { body: { textContent: string } }; window: { dispatchEvent(e: Event): void }; Element: { prototype: object } }
// the window has a <select> (Steps), whose options react-dom counts at mount: the stand-in element has none
Object.defineProperty(dom.Element.prototype, 'options', { get: () => [] })
const shown = () => dom.document.body.textContent
const rows = (): string[] => /rows\[([^\]]*)\]/.exec(shown())![1].split(',').filter(Boolean)
const chips = (): string[] => /chips\[([^\]]*)\]/.exec(shown())![1].split(',').filter(Boolean)
/** The n of "All (n)": how many candidates an unrestricted plan may use; null where the window does not say "All". */
const allCount = (): number | null => {
  const found = /All \((\d+)\)/.exec(shown())
  return found ? Number(found[1]) : null
}
const api = { openFile: () => undefined, openToolResult: () => undefined } as unknown as Parameters<typeof CloningView>[0]['api']
const told = () => settled(() => dom.window.dispatchEvent(new Event(ENZYMES_CHANGED_EVENT)))
/** The enzyme manager's way of making an enzyme: stored, then the event. A cut of its own: 8 and 12 where BsaI, with the same site, cuts at 7 and 11 (one row with BsaI, one candidate with it). */
const makeEnzyme = (name: string, site = 'GGTCTC') => {
  mergeCustomEnzymes({ [name.toLowerCase()]: buildEnzyme({ name, site, topSnipOffset: 8, bottomSnipOffset: 12, isType2S: true }) })
  return told()
}
const takeEnzymesAway = () => {
  localStorage.setItem(CUSTOM_ENZYMES_KEY, '{}')
  return told()
}

beforeEach(() => installLocalStorageMock())
// a window that a failed test left mounted would answer the next test's questions
const windows: { unmount: () => Promise<void> }[] = []
afterEach(async () => {
  for (const w of windows.splice(0)) await w.unmount()
})
const openTheWindow = async () => {
  const m = await mount(<CloningView api={api} />)
  windows.push(m)
  return m
}

describe('the open window and the enzymes of the app', () => {
  it('lists an enzyme made while it is open, in its rows and in "All (n)", and no longer once the enzyme is taken away', async () => {
    await openTheWindow()
    const rowsBefore = rows()
    const countBefore = allCount()
    expect(countBefore, 'the window says "All (n)" while nothing is restricted').not.toBeNull()
    expect(rowsBefore).not.toContain('MyCut')

    await makeEnzyme('MyCut')
    expect(rows()).toEqual([...rowsBefore, 'MyCut'].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })))
    expect(allCount()).toBe(countBefore! + 1)

    await takeEnzymesAway()
    expect(rows()).toEqual(rowsBefore)
    expect(allCount()).toBe(countBefore)
  })

  it('an enzyme that cuts like a library enzyme is a name of that row and no row of its own, so "All (n)" stays as it is', async () => {
    await openTheWindow()
    const rowsBefore = rows()
    const countBefore = allCount()
    // the cut of BsaI under a name of its own
    mergeCustomEnzymes({ mybsailike: buildEnzyme({ name: 'MyBsaIlike', site: 'GGTCTC', topSnipOffset: 7, bottomSnipOffset: 11, isType2S: true }) })
    await told()
    expect(rows()).toEqual(rowsBefore)
    expect(allCount()).toBe(countBefore)
    // it is a way to find the row of BsaI
    expect((chooser.props as ComboProps).options.find((o) => o.name === 'BsaI')?.aliases).toContain('MyBsaIlike')
  })

  it('an enzyme the plan is restricted to leaves the restriction when it is taken away, and the window says "All (n)" again', async () => {
    await openTheWindow()
    const countBefore = allCount()
    await makeEnzyme('MyCut')
    // the user restricts the plan to the new enzyme: the chooser hands the window its list
    await settled(() => (chooser.props as ComboProps).onChange(['MyCut']))
    expect(chips()).toEqual(['MyCut'])
    expect(allCount(), 'restricted: the window does not say "All"').toBeNull()

    await takeEnzymesAway()
    expect(chips()).toEqual([])
    expect(allCount()).toBe(countBefore)
  })
})
