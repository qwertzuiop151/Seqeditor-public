// What Add table says about a list that has the two header columns but no oligo yet.
//
// Whole-app review packet 3, io-oligo-lists-and-primer-annotation-07: the condition tested was "no oligos", the toast said "No
// “Oligo Name” and “Sequence” columns found." / "Unrecognized table", and the list was stored as a valid target all the same
// (the message names the condition that was tested). The REAL hook is mounted on a container that does nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const stored = new Map<string, string>()
  const toasts: string[] = []
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, String(v)), removeItem: (k: string) => void stored.delete(k) }
  const toast = (kind: string) => (msg: string, title: string) => void toasts.push(`${kind}|${title}|${msg}`)
  g.window = {
    addEventListener() {},
    removeEventListener() {},
    toastr: { info: toast('info'), warning: toast('warning'), error: toast('error'), success: toast('success') },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { stored, toasts }
})

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { useOligoTables, type OligoTablesApi } from './useOligoTables'
import { loadStoredOligoTables, saveStoredOligoTables } from './oligoTableStore'
import { forgetParsedLists } from './oligoSources'

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const unmounts: Array<() => Promise<void>> = []

async function openWindow(): Promise<{ readonly api: OligoTablesApi }> {
  const box = { api: null as OligoTablesApi | null }
  function Probe() {
    box.api = useOligoTables(true)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  unmounts.push(() => act(async () => root.unmount()))
  await settle()
  return {
    get api() {
      return box.api!
    },
  }
}
const csvFile = (name: string, text: string) => new File([text], name)
async function add(w: { readonly api: OligoTablesApi }, file: File): Promise<string[]> {
  env.toasts.length = 0
  await act(async () => w.api.addFiles([file]))
  await settle()
  return [...env.toasts]
}

beforeEach(() => {
  env.stored.clear()
  forgetParsedLists()
  saveStoredOligoTables([])
})
afterEach(async () => {
  for (const u of unmounts.splice(0)) await u()
})

describe('Add table with a list that has the columns but no oligo yet', () => {
  it('does not say the columns were not found, and the list is stored', async () => {
    const w = await openWindow()
    const toasts = await add(w, csvFile('new-personal-list.csv', 'Oligo Name,Sequence\n'))
    expect(loadStoredOligoTables().map((t) => t.name)).toEqual(['new-personal-list.csv'])
    expect(toasts.join(' ')).not.toMatch(/columns found|Unrecognized table/)
    expect(toasts).toEqual(['info|Empty oligo table|new-personal-list.csv holds no oligos.'])
  })

  it('control: a file without the columns still gets the columns message', async () => {
    const w = await openWindow()
    const toasts = await add(w, csvFile('notes.csv', 'Date,Comment\n2026-11-22,hello\n'))
    expect(toasts).toEqual(['warning|Unrecognized table|No “Oligo Name” and “Sequence” columns found.'])
  })

  it('control: a list with oligos gets no warning', async () => {
    const w = await openWindow()
    const toasts = await add(w, csvFile('full.csv', 'Oligo Name,Sequence\np1,ACGTACGTACGTACGTAAAA\n'))
    expect(toasts.filter((t) => t.startsWith('warning'))).toEqual([])
  })
})
