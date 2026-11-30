// 29.11.2026, THE CHOSEN LIST DEFINES THE NAMES of the oligos it holds (cloning/primerNames.ts): the REAL Custom cloning window is mounted here (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts),
// with the real planners behind a stand-in for the worker client, and with two oligo lists that hold some of the plan's oligos by their bases. What needs the application around it is replaced: the oligo tables
// (a store the test fills), the badge, the enzyme chooser, and the right column, whose stand-in shows what the window handed it (the plan, the names the chosen list gives) beside the REAL list chooser
// and the REAL hook of the chosen list (`useOwnOligoList`, as the right column uses it). So what is checked is the window's own wiring: the plan the right column gets is renamed by the chosen list, a tile
// chosen re-labels it at once, another loaded list gives nothing, and the remembered names stay what they were. Expectations are worked out by hand from the two small lists written here.
//
//   chosen list oJF.xlsx : oligo 1 as oJF1997 (as a cell may write it: 5'-, lower case), oligo 2 as oJF1998
//   other list oDC.xlsx  : oligo 1 as oDC777, oligo 3 as oDC900
//   remembered           : oligo n as oRem<n>
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { installLocalStorageMock } from '../../enzymes/localStorageMock'
import { listOf } from '../../io/oligoTablesApiForTests'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import { addAssemblyPart, clearAssemblyParts, resetAssemblyPartsCache } from './assemblyParts'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { loadPrimerNames, primerKey, withPrimerName } from './primerNames'
import CloningView from './CloningView'

interface Handed {
  plan: { primers: { name: string; sequence: string }[] }
  listNames: ReadonlyMap<string, string>
}
const seen = vi.hoisted(() => ({
  tables: { tables: [] as unknown[], merged: { oligos: [] as unknown[] } },
  listeners: new Set<() => void>(),
  handed: null as unknown,
}))
vi.mock('../../io/useOligoTables', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useOligoTables: () =>
      useSyncExternalStore(
        (onChange) => (seen.listeners.add(onChange), () => void seen.listeners.delete(onChange)),
        () => seen.tables,
      ),
  }
})
vi.mock('../../ui/WipBadge', () => ({ default: () => null }))
vi.mock('../../enzymes/EnzymeCombobox', () => ({ default: () => null }))
// the client of the worker: the plan of a job is made at once by the real planners and handed back, as the worker would
vi.mock('./cloningPlanClient', async () => {
  const { runCloningPlanJob } = await import('./cloningPlanJob')
  return {
    requestCloningPlan: (job: unknown, done: (plan: unknown) => void) => {
      queueMicrotask(() => done(runCloningPlanJob(job as never)))
      return () => undefined
    },
  }
})
// the right column: what it is handed is kept, the names of the plan and of the chosen list are shown, and the REAL chooser with the REAL hook stands in it, as in PlanResult
vi.mock('./PlanResult', async () => {
  const { createElement: h } = await import('react')
  const chooser = await import('./OligoListChooser')
  return {
    default: (props: Handed & { tables: never }) => {
      seen.handed = props
      const { fileLists, chosen, chooseList } = chooser.useOwnOligoList(props.tables, 'Custom cloning')
      return h(
        'section',
        null,
        h(chooser.default, { tables: props.tables, fileLists, chosen, chooseList, standalone: false, step: 'number', line: null }),
        h('output', { 'data-names': '' }, props.plan.primers.map((p) => p.name).join('|')),
        h('output', { 'data-held': '' }, [...props.listNames.values()].sort().join('|')),
      )
    },
  }
})

// the window has a <select> (Steps), whose options react-dom counts at mount: the stand-in element has none
Object.defineProperty(dom.Element.prototype, 'options', { get: () => [] })
const api = { openFile: () => undefined, openToolResult: () => undefined } as unknown as Parameters<typeof CloningView>[0]['api']

const setTables = (tables: unknown[]) => {
  seen.tables = { tables, merged: { oligos: [] } }
  for (const l of [...seen.listeners]) l()
}
const listWith = (name: string, rows: Array<[string, string]>): StoredOligoTable => listOf(name, 0, { parse: { oligos: rows.map(([n, s]) => ({ name: n, sequence: s })), skipped: 0 } })
const output = (attr: string): string => everyNode(dom.document.body).find((n) => n.attributes?.[attr] !== undefined)?.textContent ?? ''
const names = () => output('data-names').split('|')
const held = () => output('data-held')
const tile = (label: string): ShimNode => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.attributes?.role === 'radio' && n.textContent === label)!
const choose = (label: string) => settled(() => void dom.fire(tile(label), 'click'))

beforeEach(() => {
  installLocalStorageMock()
  resetAssemblyPartsCache()
  seen.tables = { tables: [], merged: { oligos: [] } }
  seen.handed = null
})
afterEach(() => clearAssemblyParts())

describe('the Custom cloning window and the list that is chosen', () => {
  it('renames its plan by the chosen list, re-labels it at once when another tile is chosen, and leaves the remembered names alone', async () => {
    for (const [i, len] of [600, 500, 700].entries()) addAssemblyPart({ name: `P${i + 1}`, sequence: randomDna(len, i + 1, ALL_SITES), source: `P${i + 1}` })
    const m = await mount(createElement(CloningView, { api }))
    try {
      await act(async () => undefined) // the plan comes back
      const first = seen.handed as Handed
      expect(first, 'the window handed its plan to the right column').not.toBeNull()
      const bases = first.plan.primers.map((p) => p.sequence)
      const planners = first.plan.primers.map((p) => p.name)
      expect(bases.length).toBeGreaterThanOrEqual(4)
      expect(planners.slice(0, 4)).toEqual(['Primer 1', 'Primer 2', 'Primer 3', 'Primer 4'])
      expect(names()).toEqual(planners) // nothing named, no list: the planners' numbers

      // the oligos are remembered under oRem<n> (an earlier Number oligos), and the two lists are loaded: none is chosen yet
      let remembered = {}
      for (const [i, seq] of bases.slice(0, 4).entries()) remembered = withPrimerName(remembered, seq, `oRem${i + 1}`)
      const asACellWritesIt = `5'-${bases[0].toLowerCase()}-3'`
      const oJF = listWith('oJF.xlsx', [['oJF1997', asACellWritesIt], ['oJF1998', bases[1]]])
      const oDC = listWith('oDC.xlsx', [['oDC777', bases[0]], ['oDC900', bases[2]]])
      await settled(() => setTables([oJF, oDC]))
      await act(async () => undefined)
      expect(names().slice(0, 4)).toEqual(['oRem1', 'oRem2', 'oRem3', 'oRem4'])
      expect(held()).toBe('')

      // the oJF tile: oligos 1 and 2 are the list's, 3 and 4 stay as remembered, and the right column is handed the names the list gives
      await choose('oJF.xlsx')
      expect(names().slice(0, 4)).toEqual(['oJF1997', 'oJF1998', 'oRem3', 'oRem4'])
      expect(held()).toBe('oJF1997|oJF1998')
      expect((seen.handed as Handed).listNames.get(bases[0])).toBe('oJF1997') // keyed by the bases, however the cell wrote them
      // the sequences did not move: only names
      expect((seen.handed as Handed).plan.primers.map((p) => p.sequence)).toEqual(bases)

      // the oDC tile: the oJF list gives nothing any more; oligos 1 and 3 are the oDC list's, 2 and 4 are remembered
      await choose('oDC.xlsx')
      expect(names().slice(0, 4)).toEqual(['oDC777', 'oRem2', 'oDC900', 'oRem4'])
      expect(held()).toBe('oDC777|oDC900')

      // back to the oJF tile: its names are back at once
      await choose('oJF.xlsx')
      expect(names().slice(0, 4)).toEqual(['oJF1997', 'oJF1998', 'oRem3', 'oRem4'])

      // what was remembered is what it was: no name of a list was written into it
      expect(loadPrimerNames()).toEqual(Object.fromEntries(bases.slice(0, 4).map((seq, i) => [primerKey(seq), `oRem${i + 1}`])))
      void remembered
    } finally {
      await m.unmount()
    }
  })

  it('with one list loaded that list is the chosen one at once: its oligos carry its names without a click', async () => {
    for (const [i, len] of [600, 500, 700].entries()) addAssemblyPart({ name: `P${i + 1}`, sequence: randomDna(len, i + 1, ALL_SITES), source: `P${i + 1}` })
    const m = await mount(createElement(CloningView, { api }))
    try {
      await act(async () => undefined)
      const bases = (seen.handed as Handed).plan.primers.map((p) => p.sequence)
      await settled(() => setTables([listWith('Only.xlsx', [['oOnly1', bases[2]]])]))
      await act(async () => undefined)
      expect(names().slice(0, 4)).toEqual(['Primer 1', 'Primer 2', 'oOnly1', 'Primer 4'])
      expect(held()).toBe('oOnly1')
    } finally {
      await m.unmount()
    }
  })
})
