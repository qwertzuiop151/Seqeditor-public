// The Manual view of the PCR window (PcrManualPanel, PcrView.tsx) holds the reaction: one search field that finds oligos of the tables by name or by a stretch of their bases and also takes a typed
// or pasted sequence, the list of the primers, and the PCR of that list on its right. Until now only the lengths the list prints, the removal of a primer and the paste of a block were driven on the real
// panel (reactionOfTheManualPcrView.test.ts, mapPrimerMarkBelongsToThePrimerNotToItsName.test.tsx); the search, Enter, "Add all", a typed primer, the cap and what the panel simulates were pinned by the
// pure rules only, and by the text of two lines of the file. Here the REAL panel is mounted (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts), text is typed into its field and keys
// are pressed, and what it lists and what its result says are read; the expected values are worked out from where the primers are cut from the template, never from the code under test.
import { afterEach, describe, expect, it, vi } from 'vitest'
// React decides at load whether the DOM supports the input event; the stand-in declares none, so it is declared before react-dom loads (typing into the field is driven below)
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const stand = (await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')) as { document: Record<string, unknown> }
  stand.document.oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { useState, type ReactElement } from 'react'
import PcrManualPanel from './PcrView'
import type { PcrPrimer } from './inSilicoPcr'
import type { ReactionPrimer } from './pcrWorkbench'

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  value?: string
  type?: string
  dispatchEvent(ev: Record<string, unknown>): boolean
}
const dom = shim as { document: { body: ShimNode }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
const everyNode = (n: ShimNode, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const text = () => dom.document.body.textContent
const field = (): ShimNode => everyNode(dom.document.body).find((n) => n.tagName === 'INPUT')!
const typeInto = (typed: string) =>
  settled(() => {
    field().type = 'text'
    field().value = typed
    dom.fire(field(), 'input', {})
  })
const press = (key: string) => settled(() => void dom.fire(field(), 'keydown', { key }))
/** Paste into the field; resolves to false when the panel took the paste itself (the default action was prevented). */
async function paste(pasted: string): Promise<boolean> {
  let allowed = true
  await settled(() => {
    allowed = field().dispatchEvent({ type: 'paste', bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 0, clientY: 0, clipboardData: { getData: () => pasted } })
  })
  return allowed
}
/** What the list under the field offers, one entry per button of it. */
const offered = () =>
  everyNode(dom.document.body)
    .filter((n) => n.tagName === 'BUTTON' && (n.textContent.startsWith('+ ') || n.textContent.startsWith('+')))
    .map((n) => ({ text: n.textContent, disabled: n.attributes?.disabled === '', title: n.attributes?.title }))
const clickOffered = (start: string) => settled(() => void dom.fire(everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent.startsWith(start)), 'click'))
/** The primers of the reaction as the list shows them: name, the sequence that is simulated (first line of the tooltip) and the length it prints. */
const reaction = () =>
  everyNode(dom.document.body)
    .filter((n) => n.tagName === 'DIV' && n.childNodes.some((c) => c.tagName === 'BUTTON' && c.attributes?.['aria-label']?.startsWith('Remove ')))
    .map((n) => ({ name: n.childNodes[0].textContent, sequence: n.attributes!.title.split('\n')[0], length: n.childNodes[1].textContent }))
const rowsOf = (first: string): string[][] => {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === first)
  if (!table) return []
  return everyNode(table)
    .filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD'))
    .map((tr) => tr.childNodes.filter((c) => c.tagName === 'TD').map((c) => c.textContent))
}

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
const rc = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A']).join('')

const T = dna(3000, 7)
const piece = (at: number) => T.slice(at, at + 24)
// The oligo tables, the way the lab writes cells: bare, in 5'-...-3' notation, in blocks of ten. Every one of them is 24 bases.
const ALPHA = piece(100)
const BETA = piece(300)
const GAMMA = piece(500)
const TABLE: PcrPrimer[] = [
  { name: 'oAlpha', sequence: `5'-${ALPHA}-3'` },
  { name: 'oBeta', sequence: `${BETA.slice(0, 10)} ${BETA.slice(10, 20)} ${BETA.slice(20)}` },
  { name: 'oGamma', sequence: GAMMA },
  { name: 'pDelta', sequence: piece(700) },
]

function Frame({ table = TABLE, seed = [], k = 12, circular = true }: { table?: PcrPrimer[]; seed?: ReactionPrimer[]; k?: number; circular?: boolean }) {
  const [selected, setSelected] = useState<ReactionPrimer[]>(seed)
  return <PcrManualPanel sequence={T} circular={circular} k={k} tableOligos={table} selected={selected} setSelected={setSelected} api={{} as never} />
}

describe('the search under the field', () => {
  it('offers the oligos whose NAME holds what is typed, each with its length in bases (not the characters of its cell), and "Add all" for two or more', async () => {
    await show(<Frame />)
    expect(offered()).toEqual([])
    await typeInto('o')
    expect(offered().map((o) => o.text)).toEqual(['+ Add all 3 matches', '+ oAlpha24 nt', '+ oBeta24 nt', '+ oGamma24 nt'])
  })

  it('finds an oligo by a stretch of its bases as well, in either case', async () => {
    await show(<Frame />)
    await typeInto(BETA.slice(2, 8).toLowerCase()) // inside the first block of the cell of oBeta
    expect(offered().map((o) => o.text)).toEqual(['+ oBeta24 nt'])
  })

  it('says "No primer matches" for a search that finds nothing, naming what was searched', async () => {
    await show(<Frame />)
    await typeInto('zzz')
    expect(offered()).toEqual([])
    expect(text()).toContain('No primer matches “zzz”.')
  })

  it('a click on an entry puts the oligo into the reaction and empties the field; the oligo is then left out of the list', async () => {
    await show(<Frame />)
    await typeInto('o')
    await clickOffered('+ oBeta')
    expect(reaction().map((r) => r.name)).toEqual(['oBeta'])
    expect(field().value).toBe('')
    expect(offered()).toEqual([])
    await typeInto('o')
    expect(offered().map((o) => o.text)).toEqual(['+ Add all 2 matches', '+ oAlpha24 nt', '+ oGamma24 nt'])
  })

  it('"Add all" puts every match into the reaction and empties the field; when all matches are in it the list says so, not that nothing matches', async () => {
    await show(<Frame />)
    await typeInto('o')
    await clickOffered('+ Add all 3 matches')
    expect(reaction().map((r) => [r.name, r.length])).toEqual([['oAlpha', '24 nt'], ['oBeta', '24 nt'], ['oGamma', '24 nt']])
    expect(field().value).toBe('')
    await typeInto('o')
    expect(offered()).toEqual([])
    expect(text()).toContain('Every primer matching “o” is already in the reaction.')
    expect(text()).not.toContain('No primer matches')
  })

  it('Enter takes the first match, and nothing else when there is none', async () => {
    await show(<Frame />)
    await typeInto('o')
    await press('Enter')
    expect(reaction().map((r) => r.name)).toEqual(['oAlpha'])
    expect(field().value).toBe('')
    await typeInto('zzz')
    await press('Enter')
    expect(reaction().map((r) => r.name)).toEqual(['oAlpha'])
    expect(field().value).toBe('zzz')
  })
})

describe('a primer that is typed', () => {
  const typed = piece(900)

  it('is offered as a primer from 10 bases on, with its length, and not below', async () => {
    await show(<Frame />)
    await typeInto(typed.slice(0, 9))
    expect(offered()).toEqual([])
    await typeInto(typed.slice(0, 10))
    expect(offered().map((o) => o.text)).toEqual(['+ Add as primer10 nt'])
    expect(text()).not.toContain('No primer matches') // the entry is the answer: no second line that says nothing was found
    await typeInto(`${typed.slice(0, 10)} ${typed.slice(10, 20)} ${typed.slice(20)}`) // in blocks of ten
    expect(offered().map((o) => o.text)).toEqual(['+ Add as primer24 nt'])
  })

  it('is added by Enter or by a click on its entry, numbered after the primers of the reaction, and the field is emptied', async () => {
    await show(<Frame />)
    await typeInto(typed)
    await press('Enter')
    expect(reaction()).toEqual([{ name: 'Primer 1', sequence: typed, length: '24 nt' }])
    expect(field().value).toBe('')
    await typeInto(piece(1100))
    await clickOffered('+ Add as primer')
    expect(reaction().map((r) => r.name)).toEqual(['Primer 1', 'Primer 2'])
    expect(field().value).toBe('')
  })

  it('keeps the name it was typed with', async () => {
    await show(<Frame />)
    await typeInto(`oNew ${typed}`)
    expect(offered().map((o) => o.text)).toEqual(['+ Add as primer24 nt'])
    await press('Enter')
    expect(reaction()).toEqual([{ name: 'oNew', sequence: typed, length: '24 nt' }])
  })

  it('is refused, with the reason in the tooltip of its entry, when the reaction holds the most it can (400 primers)', async () => {
    const full = Array.from({ length: 400 }, (_, i) => ({ name: `f${i}`, sequence: dna(24, 5000 + i) }))
    await show(<Frame seed={full} />)
    await typeInto(typed)
    const entry = offered()[0]
    expect(entry.text).toBe('+ Add as primer24 nt')
    expect(entry.disabled).toBe(true)
    expect(entry.title).toBe('The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.')
    await press('Enter')
    expect(reaction()).toHaveLength(400)
    expect(field().value).toBe(typed) // nothing was taken, so the field keeps what was typed
  })

  it('and so is every oligo the search offers, and "Add all": disabled with the number that would not fit', async () => {
    const full = Array.from({ length: 400 }, (_, i) => ({ name: `f${i}`, sequence: dna(24, 5000 + i) }))
    await show(<Frame seed={full} />)
    await typeInto('o')
    expect(offered().map((o) => [o.text, o.disabled, o.title])).toEqual([
      ['+ Add all 3 matches', true, 'The reaction holds at most 400 primers. It holds 400; 3 more would exceed that.'],
      ['+ oAlpha24 nt', true, 'The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.'],
      ['+ oBeta24 nt', true, 'The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.'],
      ['+ oGamma24 nt', true, 'The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.'],
    ])
    await clickOffered('+ oBeta')
    expect(reaction()).toHaveLength(400)
  })
})

describe('a block that is pasted', () => {
  it('is taken at once when it has several lines (FASTA, "name sequence" lines), and the paste is then the panel’s own', async () => {
    await show(<Frame />)
    const taken = await paste(`>oOne\n${piece(900)}\n>oTwo\n${piece(1100)}\n`)
    expect(taken).toBe(false)
    expect(reaction().map((r) => r.name)).toEqual(['oOne', 'oTwo'])
  })

  it('is left to the field when it is one line: nothing is added', async () => {
    await show(<Frame />)
    const taken = await paste(`oOne ${piece(900)}`)
    expect(taken).toBe(true)
    expect(reaction()).toEqual([])
  })

  it('is left to the field when it does not fit under the cap of 400 primers: nothing is added and the paste is not taken over', async () => {
    const nearlyFull = Array.from({ length: 399 }, (_, i) => ({ name: `f${i}`, sequence: dna(24, 5000 + i) }))
    await show(<Frame seed={nearlyFull} />)
    const taken = await paste(`>oOne\n${piece(900)}\n>oTwo\n${piece(1100)}\n`)
    expect(taken).toBe(true)
    expect(reaction()).toHaveLength(399)
  })
})

describe('the PCR on the right', () => {
  const onMap = T.slice(1000, 1025) // what the map holds of the oligo: its 25 binding bases
  const full = 'GGATCCGGATCC' + onMap // the oligo as ordered and as the table has it: a 12 nt tail + the 25
  const reverse = rc(T.slice(2000, 2025))

  it('is empty until a primer is in the reaction', async () => {
    await show(<Frame />)
    expect(text()).not.toContain('Binding sites')
    expect(text()).not.toContain('Products')
  })

  it('is the PCR of the reaction as it is listed: a primer from the map is completed from the oligo table, so the product is the one of the whole oligo', async () => {
    const table = [{ name: 'oX', sequence: full }]
    await show(<Frame table={table} seed={[{ name: 'oX', sequence: onMap, fromMap: true }, { name: 'oR', sequence: reverse }]} />)
    expect(reaction()).toEqual([
      { name: 'oX', sequence: full, length: '37 nt' },
      { name: 'oR', sequence: reverse, length: '25 nt' },
    ])
    // independent size: 37 + 25 - 1 + (2001 - 1025) = 1,037 bp, with the 12 nt tail in it (the map's 25 bases alone would give 1,025 bp)
    expect(rowsOf('Size (bp)')).toEqual([['1037', 'oX + oR']])
    expect(rowsOf('Primer')).toEqual([['oX', '1', '1025 (fwd)'], ['oR', '1', '2001 (rev)']])
  })
})
