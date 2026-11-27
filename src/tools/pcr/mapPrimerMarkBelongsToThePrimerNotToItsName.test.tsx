// A primer taken from a MAP holds only its binding bases, so the Manual PCR completes it from the oligo table by its name (issue #142, mapPrimerTail.ts). The window used to
// remember WHICH NAMES had come from a map (a set of names the frame held), and removing a primer never took its name out of the set: a primer typed or pasted later under the same
// name was treated as a map primer, and its own sequence was replaced by the table's (review of 27.11.2026, item G15). The mark is on the primer now, so it goes with it.
// Driven on the real manual panel (PcrView.tsx), mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts): the remove button, "Clear", "Pick from
// map" and the paste into the search field are the panel's own handlers; the frame around it holds the reaction as the window's frame does.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import PcrManualPanel from './PcrView'
import { asMapPrimers, type ReactionPrimer } from './pcrWorkbench'
import type { PcrPrimer } from './inSilicoPcr'

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
}
const dom = shim as { document: { body: ShimNode }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
const everyNode = (n: ShimNode, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const button = (label: string): ShimNode => {
  const found = everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && (n.attributes?.['aria-label'] === label || n.textContent === label))
  if (!found) throw new Error(`no button "${label}"`)
  return found
}
/** The primers the list on the left shows: name, the sequence that is simulated (the first line of the row's tooltip) and the length it prints. */
const listed = () =>
  everyNode(dom.document.body)
    .filter((n) => n.tagName === 'DIV' && /^[ACGT]{10,}/.test(n.attributes?.title ?? ''))
    .map((n) => ({ name: n.childNodes[0].textContent, sequence: n.attributes!.title.split('\n')[0], length: n.childNodes[1].textContent }))
const click = (label: string) => settled(() => void dom.fire(button(label), 'click'))
const paste = (text: string) => {
  const input = everyNode(dom.document.body).find((n) => n.tagName === 'INPUT')!
  return settled(() => void dom.fire(input, 'paste', { clipboardData: { getData: () => text } }))
}

// every window a test mounts is taken down again, also when its assertion fails (the next test reads the whole document)
const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => void mounted.push(await mount(element))

function dna(n: number, seed: number): string {
  let a = seed | 0
  let s = ''
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    s += 'ACGT'[((t ^ (t >>> 14)) >>> 0) % 4]
  }
  return s
}
const T = dna(3000, 7)
const ON_MAP = T.slice(1000, 1022) // what the map holds of oX: its 22 binding bases
const FULL = 'GGATCCAAGG' + ON_MAP // the oligo as ordered and as the table has it: 10 nt tail + the 22
const REV = dna(24, 31)
const TYPED = T.slice(2000, 2024) // another sequence, typed under the name of oX
const TABLE: PcrPrimer[] = [{ name: 'oX', sequence: FULL }]

/** The window's frame, as far as the reaction goes: the primers a map handed over are marked, the rest of the reaction is what the panel adds. */
function Frame({ fromMap = [], pick = null }: { fromMap?: PcrPrimer[]; pick?: PcrPrimer | null }) {
  const [selected, setSelected] = useState<ReactionPrimer[]>(() => asMapPrimers(fromMap))
  return <PcrManualPanel sequence={T} circular k={12} tableOligos={TABLE} selected={selected} setSelected={setSelected} api={{ pickPrimerFromMap: async () => pick } as never} />
}

describe('a primer from a map is completed from the oligo table, a primer typed under its name is not', () => {
  it('control: a primer that a map handed over is listed with the sequence of the table', async () => {
    await show(<Frame fromMap={[{ name: 'oX', sequence: ON_MAP }]} />)
    expect(listed()).toEqual([{ name: 'oX', sequence: FULL, length: '32 nt' }])
  })

  it('control: a primer that is picked from the map is too', async () => {
    await show(<Frame pick={{ name: 'oX', sequence: ON_MAP }} />)
    expect(listed()).toEqual([])
    await click('Pick from map')
    expect(listed()).toEqual([{ name: 'oX', sequence: FULL, length: '32 nt' }])
  })

  it('a primer pasted under the name of a map primer that was REMOVED keeps its own sequence', async () => {
    await show(<Frame fromMap={[{ name: 'oX', sequence: ON_MAP }]} />)
    await click('Remove oX')
    expect(listed()).toEqual([])
    await paste(`oX ${TYPED}\n`)
    expect(listed()).toEqual([{ name: 'oX', sequence: TYPED, length: '24 nt' }])
  })

  it('the same after "Clear"', async () => {
    await show(<Frame fromMap={[{ name: 'oX', sequence: ON_MAP }, { name: 'oR', sequence: REV }]} />)
    await click('Clear')
    expect(listed()).toEqual([])
    await paste(`oX ${TYPED}\n`)
    expect(listed()).toEqual([{ name: 'oX', sequence: TYPED, length: '24 nt' }])
  })

  it('the same for a primer that was picked from the map and removed', async () => {
    await show(<Frame pick={{ name: 'oX', sequence: ON_MAP }} />)
    await click('Pick from map')
    await click('Remove oX')
    await paste(`oX ${TYPED}\n`)
    expect(listed()).toEqual([{ name: 'oX', sequence: TYPED, length: '24 nt' }])
  })

  it('a primer pasted under the name of a map primer that is still in the reaction stays what was pasted: two primers of one name, told apart by name', async () => {
    await show(<Frame fromMap={[{ name: 'oX', sequence: ON_MAP }]} />)
    await paste(`oX ${TYPED}\n`)
    expect(listed()).toEqual([
      { name: 'oX', sequence: FULL, length: '32 nt' },
      { name: 'oX (2)', sequence: TYPED, length: '24 nt' },
    ])
  })
})
