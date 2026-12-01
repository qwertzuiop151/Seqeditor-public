// Enter in the search field of the Golden Gate window adds the first row of the list that is not chosen yet (his wish, 01.12.2026), and the list it acts on is the one of the text as it is typed:
// the list of the window follows the text only after the pause of the field, and Enter pressed at once after the last key must not act on the list of the text before it. The pure rule
// (`firstFragmentToAdd`) and the list for a text (`groupsOfText` of the real hook, mounted on the DOM stand-in as in the test of the lists) are tested here; the wiring in the window itself (the key, the
// pause, the emptied field and its focus) is driven by flow B13 of dev/golden-gate/golden-gate-end-to-end-window-behaviours.mjs, which cannot run in this environment (the window reaches the OVE store).
import { mount } from '../../workspace/headlessDomForComponentTests'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import type { SourcePart } from './assemble'
import { chosenMemberOf, firstFragmentToAdd, recordId, type FragmentGroup } from './fragmentIndex'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, dest, entry, filler, recordOfPart } from './syntheticParts'
import { useFragmentsAndAssembly } from './useFragmentsAndAssembly'

type Input = Parameters<typeof useFragmentsAndAssembly>[0]
let seen: ReturnType<typeof useFragmentsAndAssembly>
function Probe(input: Input) {
  seen = useFragmentsAndAssembly(input)
  return null
}
async function derive(input: Input): Promise<typeof seen> {
  const m = await mount(<Probe {...input} />)
  const out = seen
  await m.unmount()
  return out
}

const record = (part: SourcePart): SearchRecord => recordOfPart(part, { features: [] })
const idOf = (part: SourcePart) => recordId(record(part))

// a promoter A to B, two different modules for the slot B to C and a third that is the SAME fragment as the first of them (a copy under another name), a terminator C to D, a destination vector D to A
const pProm = entry('pProm', OH.A, filler(120, 1), OH.B, 1)
const pTag = entry('pTag', OH.B, filler(120, 2), OH.C, 2)
const pTagCopy = entry('pTagCopy', OH.B, filler(120, 2), OH.C, 2)
const pTag2 = entry('pTag2', OH.B, filler(100, 12), OH.C, 12)
const pTerm = entry('pTerm', OH.C, filler(120, 3), OH.D, 3)
const pDest = dest('pDest', OH.A, OH.D, 4).part
const KIT = [pProm, pTag, pTagCopy, pTag2, pTerm, pDest]
const records = KIT.map(record)
const input = (over: Partial<Input> = {}): Input => ({ records, enzyme: BSAI, system: GREENGATE_SYSTEM, query: '', showEmpty: false, selectedIds: [], ...over })
const names = (groups: readonly FragmentGroup[]) => groups.map((g) => g.first.partName)

describe('the fragment Enter adds', () => {
  it('is the first row of the list when nothing is chosen', async () => {
    const out = await derive(input())
    expect(firstFragmentToAdd(out.groups, [])?.partName).toBe('pProm')
    expect(firstFragmentToAdd(out.groupsOfText('pTag'), [])?.partName).toBe('pTag')
  })

  it('skips a row that is chosen already and takes the next one that is not', async () => {
    const out = await derive(input())
    const typed = out.groupsOfText('pT') // pTag (with its copy), pTag2, pTerm
    expect(names(typed)).toEqual(['pTag', 'pTag2', 'pTerm'])
    expect(firstFragmentToAdd(typed, [idOf(pTag)])?.partName).toBe('pTag2')
    // a chosen member ANYWHERE in the group makes the row chosen: the copy of pTag stands for the same row
    expect(firstFragmentToAdd(typed, [idOf(pTagCopy)])?.partName).toBe('pTag2')
    expect(firstFragmentToAdd(typed, [idOf(pTag), idOf(pTag2)])?.partName).toBe('pTerm')
  })

  it('is nothing where the list is empty or every row of it is chosen: the text stays', async () => {
    const out = await derive(input())
    expect(firstFragmentToAdd(out.groupsOfText('nothing of the kind'), [])).toBeNull()
    expect(firstFragmentToAdd(out.groupsOfText('pTag2'), [idOf(pTag2)])).toBeNull()
    expect(firstFragmentToAdd([], [])).toBeNull()
  })

  it('the member that is chosen stands for its group, as the list shows it', async () => {
    const out = await derive(input())
    const tagGroup = out.groups.find((g) => g.first.partName === 'pTag')!
    expect(tagGroup.members.map((m) => m.partName).sort()).toEqual(['pTag', 'pTagCopy'])
    expect(chosenMemberOf(tagGroup, [])).toBeUndefined()
    expect(chosenMemberOf(tagGroup, [idOf(pTagCopy)])?.partName).toBe('pTagCopy')
  })
})

describe('the list for a text that has not settled yet', () => {
  it('is the list of THAT text while the list of the window still follows the text before it', async () => {
    // the settled copy of the field is empty, the user has typed "pTag2" and pressed Enter within the pause of the field
    const out = await derive(input({ query: '' }))
    expect(names(out.groups)).toEqual(['pProm', 'pTag', 'pTag2', 'pTerm', 'pDest'])
    expect(names(out.groupsOfText('pTag2'))).toEqual(['pTag2'])
    expect(firstFragmentToAdd(out.groupsOfText('pTag2'), [])?.partName).toBe('pTag2')
  })

  it('is the list the window would show for that text once it has settled', async () => {
    for (const text of ['pTag', 'pT', 'pTerm', 'GGTCTC', 'no such thing', '']) {
      const settled = await derive(input({ query: text }))
      const typedNow = (await derive(input({ query: '' }))).groupsOfText(text)
      expect(names(typedNow), text).toEqual(names(settled.groups))
      expect(typedNow.map((g) => g.members.length), text).toEqual(settled.groups.map((g) => g.members.length))
    }
  })

  it('leaves out what no longer fits beside the chosen parts, as the list does: the other module for a taken slot is not offered', async () => {
    const out = await derive(input({ selectedIds: [idOf(pTag)] }))
    expect(names(out.groupsOfText('pTag'))).toEqual(['pTag'])
    expect(firstFragmentToAdd(out.groupsOfText('pTag'), [idOf(pTag)])).toBeNull()
  })
})

describe('the window wires Enter to it', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('the search field asks for the first row of the TEXT AS TYPED, not of the settled list, and only for a text', () => {
    expect(view).toMatch(/const addFirstOfTypedText = \(\) => \{\n\s*if \(query\.trim\(\) === ''\) return\n\s*const f = firstFragmentToAdd\(groupsOfText\(query\), selectedIds\)\n\s*if \(f\) add\(f\.partId\)\n\s*\}/)
    expect(view).toMatch(/onKeyDown=\{\(e\) => \{ if \(e\.key === 'Enter' && !e\.nativeEvent\?\.isComposing\) \{ e\.preventDefault\(\); addFirstOfTypedText\(\) \} \}\}/)
  })

  it('adding a part empties the field and the settled copy and keeps the focus there (the one `add`, shared with the click on a row)', () => {
    expect(view).toMatch(/const add = \(id: string\) => \{\n\s*setSelected\(\(s\) => withChosen\(s, id, recordFolders, !annotateParts\)\)\n\s*setQuery\(''\)\n\s*setDebounced\(''\)\n\s*searchRef\.current\?\.focus\(\)\n\s*\}/)
  })

  it('the tooltip of the field says what Enter does', () => {
    expect(view).toContain('Enter adds the first row of the list.')
  })
})
