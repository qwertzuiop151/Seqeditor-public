// A plasmid picked from the folder whose file is open in an unticked window is selected: that window is ticked (whole-app review packet 3,
// digest-08: the pick was dropped because a window of that name existed, ticked or not, and as the folder search clears its field as on
// success, nothing happened and nothing said why). Same file = same name, the rule of resolvePickedPlasmids.
//
// The real usePlasmidSelection is mounted with react-dom on the DOM stand-in.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it, vi } from 'vitest'
// the folder search UI pulls Blueprint, which node cannot load; the hook under test does not use it
vi.mock('./FolderPlasmidSearch', () => ({ default: () => null }))
import { usePlasmidSelection, type PlasmidSelection } from './PlasmidPicker'
import type { PlasmidInput } from './comparator'

const CANDIDATES: PlasmidInput[] = [
  { title: 'pDC011.gb', sequence: 'ACGT'.repeat(100), circular: true, key: 'win-1' },
  { title: 'pDC012.gb', sequence: 'GGCC'.repeat(100), circular: true, key: 'win-2' },
]
let sel: PlasmidSelection
function Host({ initial }: { initial: string[] }) {
  sel = usePlasmidSelection(CANDIDATES, initial)
  return null
}
const titles = () => sel.selection.map((p) => p.title)

describe('folder pick of a file that is open', () => {
  it('ticks the open, unticked window of that name', async () => {
    const m = await mount(<Host initial={['win-2']} />)
    expect(titles()).toEqual(['pDC012.gb'])
    await settled(() => sel.addPlasmid({ title: 'pDC011.gb', sequence: 'ACGT'.repeat(100), circular: true }))
    expect(titles()).toEqual(['pDC011.gb', 'pDC012.gb'])
    expect(sel.added).toEqual([])
    await m.unmount()
  })

  it('changes nothing when that window is ticked already', async () => {
    const m = await mount(<Host initial={['win-1']} />)
    await settled(() => sel.addPlasmid({ title: 'pDC011.gb', sequence: 'ACGT'.repeat(100), circular: true }))
    expect(titles()).toEqual(['pDC011.gb'])
    await m.unmount()
  })

  it('adds a file that is not open', async () => {
    const m = await mount(<Host initial={['win-2']} />)
    await settled(() => sel.addPlasmid({ title: 'pDC099.gb', sequence: 'ATAT'.repeat(100), circular: true }))
    expect(titles()).toEqual(['pDC012.gb', 'pDC099.gb'])
    await m.unmount()
  })
})
