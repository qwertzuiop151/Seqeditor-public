// 29.11.2026: after Number oligos with the first list's tile, the window kept the names of THAT list although the list the user worked in held the same oligos under other names, and the
// buttons for the second list were disabled with no reason, so the labelling could not be switched back to the first list. The model that follows from
// the rule that the file is the truth: THE CHOSEN LIST DEFINES THE NAMES of the oligos it holds, found by their bases. Choosing a tile re-labels at once and needs no button; another
// loaded list gives no names; an oligo the chosen list does not hold is shown under the name remembered for it, else under the planners' name; the remembered names are never overwritten
// by a list's names. Every expectation below is worked out by hand from the rule and the small lists written here, not read back from the code.
//
//   chosen list: oJF.xlsx holds A as oJF1997 (written 5'-lower case, blocks of ten, marks) and B as oJF1998
//   other list : oDC.xlsx holds A as oDC777 and C as oDC900
//   remembered : A oDC040, B oDC041, C oDC042, D oDC043        plan: Primer 1..4 = A, B, C, D
import { createElement, useMemo } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { listOf, oligoTablesApi } from '../../io/oligoTablesApiForTests'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import type { CloningPlan } from './cloningTypes'
import OligoListChooser, { useChosenOligoList } from './OligoListChooser'
import { useRememberedPrimerNames } from '../pcr/useRememberedPrimerNames'
import {
  applyPrimerNames,
  defaultPrimerNames,
  displayedPrimerNames,
  isNamedByList,
  listNamesByBases,
  loadPrimerNames,
  oligosMissingFromList,
  ownPrimerName,
  primerKey,
  withPrimerName,
} from './primerNames'

const A = 'ACTGGAAGACGATGTCCGCGGAAC'
const B = 'TACGGAAGACATACTCTTCCTTTT'
const C = 'GGTCTCATCGATCGGATTACAGGA'
const D = 'CCATGGTACCGGATTACAGGTCAA'
const A_AS_A_CELL_WRITES_IT = "5'-actggaagac gatgtccgcg gaac-3'"

const primer = (name: string, sequence: string) => ({ name, sequence, existing: false })
const PLAN = {
  primers: [primer('Primer 1', A), primer('Primer 2', B), primer('Primer 3', C), primer('Primer 4', D)],
  amplicons: [
    { name: 'PCR 1', primers: ['Primer 1', 'Primer 2'] },
    { name: 'PCR 2', primers: ['Primer 3', 'Primer 4'] },
  ],
  stages: [{ stage: 1, reactions: [{ name: 'Tube A', text: 'Primer 1 + Primer 2; Primer 3 + Primer 4' }] }],
  warnings: ['Primer 3 binds twice'],
  verification: { problems: ['Primer 4 is short'] },
} as unknown as CloningPlan

const REMEMBERED = { [primerKey(A)]: 'oDC040', [primerKey(B)]: 'oDC041', [primerKey(C)]: 'oDC042', [primerKey(D)]: 'oDC043' }
const listWith = (name: string, rows: Array<[string, string]>): StoredOligoTable => listOf(name, 0, { parse: { oligos: rows.map(([n, s]) => ({ name: n, sequence: s })), skipped: 0 } })
const OJF = listWith('oJF.xlsx', [['oJF1997', A_AS_A_CELL_WRITES_IT], ['oJF1998', B], ['oJF1500', 'GGGGGGGGGGGGGGGGGGGG']])
const ODC = listWith('oDC.xlsx', [['oDC777', A], ['oDC900', C]])

function rememberTheNames() {
  let names = {}
  for (const [seq, name] of Object.entries(REMEMBERED)) names = withPrimerName(names, seq, name)
}
const namesOf = (plan: CloningPlan) => plan.primers.map((p) => p.name)

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  rememberTheNames()
})
afterEach(() => vi.unstubAllGlobals())

describe('the names a list gives, by bases', () => {
  it('are those of its rows, each oligo asked by its bases however the cell writes them, the first row winning where two rows hold the same bases', () => {
    const names = listNamesByBases([
      { name: 'oJF1997', sequence: A_AS_A_CELL_WRITES_IT },
      { name: 'oJF2222', sequence: A }, // the same bases again: the FIRST row's name stands
      { name: '  oJF1998  ', sequence: B.replace(/T/g, 'U') }, // a name is trimmed, U is T
    ])
    expect([...names.entries()].sort()).toEqual([[A, 'oJF1997'], [B, 'oJF1998']].sort())
    expect(isNamedByList(A.toLowerCase(), names)).toBe(true)
    expect(isNamedByList(C, names)).toBe(false)
  })

  it('give nothing for a row without a name or without bases, and nothing where no list is chosen', () => {
    expect(listNamesByBases([{ name: '', sequence: A }, { name: 'oJF9', sequence: '' }, { name: 'oJF10', sequence: '5′-3′' }]).size).toBe(0)
    expect(listNamesByBases(undefined).size).toBe(0)
    expect(listNamesByBases([]).size).toBe(0)
  })

  it('"does the chosen list lack this oligo" asks the bases of EVERY row, a row without a name included', () => {
    const rows = [{ name: 'oJF1997', sequence: A_AS_A_CELL_WRITES_IT }, { name: 'oJF1998', sequence: B }, { name: '', sequence: C }]
    const missing = oligosMissingFromList(PLAN.primers, rows)
    expect(missing.map((p) => p.name)).toEqual(['Primer 4']) // A and B by name, C by its bases alone
    expect(oligosMissingFromList(PLAN.primers, undefined).map((p) => p.name)).toEqual(['Primer 1', 'Primer 2', 'Primer 3', 'Primer 4'])
  })
})

describe('the name an oligo is shown under', () => {
  const oJFNames = listNamesByBases(OJF.parse.oligos)
  const oDCNames = listNamesByBases(ODC.parse.oligos)

  it('is the chosen list\'s name where it holds the oligo, else the remembered name, else none (the caller\'s own name stands)', () => {
    expect(ownPrimerName(A, REMEMBERED, oJFNames)).toBe('oJF1997') // the list wins over the remembered oDC040
    expect(ownPrimerName(C, REMEMBERED, oJFNames)).toBe('oDC042') // the list does not hold it
    expect(ownPrimerName(C, {}, oJFNames)).toBe('') // nothing remembered either
    expect(ownPrimerName(A, REMEMBERED, new Map())).toBe('oDC040') // no list chosen
  })

  it('with oJF chosen the plan carries oJF1997, oJF1998 and the remembered names of the two it does not hold, in the list, the PCRs, the steps, the warnings and the problems; the other list gives nothing', () => {
    const shown = applyPrimerNames(PLAN, REMEMBERED, oJFNames)
    expect(namesOf(shown)).toEqual(['oJF1997', 'oJF1998', 'oDC042', 'oDC043'])
    expect(shown.amplicons.map((a) => a.primers)).toEqual([['oJF1997', 'oJF1998'], ['oDC042', 'oDC043']])
    expect(shown.stages[0].reactions[0].text).toBe('oJF1997 + oJF1998; oDC042 + oDC043')
    expect(shown.warnings).toEqual(['oDC042 binds twice'])
    expect(shown.verification.problems).toEqual(['oDC043 is short'])
    // the sequences did not move
    expect(shown.primers.map((p) => p.sequence)).toEqual([A, B, C, D])
  })

  it('with oDC chosen the names change at once: oDC777 and oDC900 from the list, the remembered oDC041 and oDC043 for the rest', () => {
    expect(namesOf(applyPrimerNames(PLAN, REMEMBERED, oDCNames))).toEqual(['oDC777', 'oDC041', 'oDC900', 'oDC043'])
  })

  it('with no list chosen every name is the remembered one', () => {
    expect(namesOf(applyPrimerNames(PLAN, REMEMBERED, new Map()))).toEqual(['oDC040', 'oDC041', 'oDC042', 'oDC043'])
    expect(namesOf(applyPrimerNames(PLAN, {}, new Map()))).toEqual(['Primer 1', 'Primer 2', 'Primer 3', 'Primer 4'])
  })

  it('an oligo of the lab keeps the name of its tables, unless the chosen list holds it under another name, and the remembered names are never used for it nor touched', () => {
    const withExisting = { ...PLAN, primers: PLAN.primers.map((p, i) => (i === 0 ? { ...p, existing: true, name: 'oLab1' } : p)) } as CloningPlan
    // no list chosen: the name it has in the tables, whatever was remembered for its bases (oDC040)
    expect(namesOf(applyPrimerNames(withExisting, REMEMBERED, new Map()))).toEqual(['oLab1', 'oDC041', 'oDC042', 'oDC043'])
    // a chosen list that does not hold it leaves its name
    expect(namesOf(applyPrimerNames(withExisting, REMEMBERED, listNamesByBases([{ name: 'oLab9', sequence: B }])))).toEqual(['oLab1', 'oLab9', 'oDC042', 'oDC043'])
    // the chosen list holds it (oJF: as oJF1997): THE CHOSEN LIST DEFINES THE NAMES of the oligos it holds, a table's own name for the same bases does not stand against it
    expect(namesOf(applyPrimerNames(withExisting, REMEMBERED, oJFNames))).toEqual(['oJF1997', 'oJF1998', 'oDC042', 'oDC043'])
    expect(loadPrimerNames()).toEqual(REMEMBERED)
  })

  it('what a saved window keeps of the names is what the window shows: the names the list gave included, the planners\' numbers and the oligos of the lab left out', () => {
    const shown = applyPrimerNames(PLAN, REMEMBERED, oJFNames)
    const defaults = defaultPrimerNames(PLAN)
    expect(displayedPrimerNames(shown, defaults)).toEqual({ [primerKey(A)]: 'oJF1997', [primerKey(B)]: 'oJF1998', [primerKey(C)]: 'oDC042', [primerKey(D)]: 'oDC043' })
    expect(displayedPrimerNames(PLAN, defaults)).toEqual({}) // nothing named: nothing to keep
    const withExisting = { ...shown, primers: shown.primers.map((p, i) => (i === 3 ? { ...p, existing: true } : p)) } as CloningPlan
    expect(Object.keys(displayedPrimerNames(withExisting, defaults)).sort()).toEqual([primerKey(A), primerKey(B), primerKey(C)].sort())
  })
})

describe('the choice of the list is ONE value that every window reads, and a choice re-labels the oligos at once', () => {
  const api = oligoTablesApi([OJF, ODC])
  /** What a window does with the choice: the chooser with its tiles, and the names of the plan under it, made from the chosen list as Custom cloning makes them. */
  function Window({ id }: { id: string }) {
    const { fileLists, chosen, chooseList } = useChosenOligoList(api)
    const listNames = useMemo(() => listNamesByBases(chosen?.parse.oligos), [chosen])
    const remembered = useRememberedPrimerNames()
    const shown = applyPrimerNames(PLAN, remembered, listNames)
    return createElement(
      'section',
      { 'data-window': id },
      createElement(OligoListChooser, { tables: api, fileLists, chosen, chooseList, standalone: false, step: 'number', line: null }),
      createElement('output', { 'data-names': id }, namesOf(shown).join(' ')),
      createElement('output', { 'data-chosen': id }, chosen?.name ?? 'none'),
    )
  }
  const find = (attr: string, id: string): ShimNode => everyNode(dom.document.body).find((n) => n.attributes?.[attr] === id)!
  const names = (id: string) => find('data-names', id).textContent
  const chosenIn = (id: string) => find('data-chosen', id).textContent
  const tile = (id: string, label: string): ShimNode => everyNode(find('data-window', id)).find((n) => n.tagName === 'BUTTON' && n.textContent === label)!
  const pick = (id: string, label: string) => settled(() => void dom.fire(tile(id, label), 'click'))
  let mounted: { unmount: () => Promise<void> } | null = null
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
  })

  it('two lists loaded and none chosen: every name is the remembered one; a click on a tile re-labels both windows at once, and the other tile and the first again do the same', async () => {
    mounted = await mount(createElement('div', null, createElement(Window, { id: 'cloning' }), createElement(Window, { id: 'pcr' })))
    expect(chosenIn('cloning')).toBe('none')
    expect(names('cloning')).toBe('oDC040 oDC041 oDC042 oDC043')

    await pick('cloning', 'oJF.xlsx')
    expect(names('cloning')).toBe('oJF1997 oJF1998 oDC042 oDC043')
    // the other window read the choice from the store: no second click, no button
    expect(chosenIn('pcr')).toBe('oJF.xlsx')
    expect(names('pcr')).toBe('oJF1997 oJF1998 oDC042 oDC043')

    await pick('pcr', 'oDC.xlsx')
    expect(names('pcr')).toBe('oDC777 oDC041 oDC900 oDC043')
    expect(names('cloning')).toBe('oDC777 oDC041 oDC900 oDC043')

    await pick('cloning', 'oJF.xlsx') // back to the first list: its names are back at once
    expect(names('cloning')).toBe('oJF1997 oJF1998 oDC042 oDC043')
    expect(names('pcr')).toBe('oJF1997 oJF1998 oDC042 oDC043')
    // none of it wrote a name into the remembered names
    expect(loadPrimerNames()).toEqual(REMEMBERED)
    expect(localStorage.getItem('seqeditor.customCloning.ownOligoList.v1')).toBe('oJF.xlsx')
  })

  it('the one loaded list is the chosen one without a click; a choice that names a list that is not loaded (any more) chooses nothing', async () => {
    const only = oligoTablesApi([OJF])
    function One() {
      const { chosen } = useChosenOligoList(only)
      return createElement('output', { 'data-chosen': 'one' }, chosen?.name ?? 'none')
    }
    localStorage.setItem('seqeditor.customCloning.ownOligoList.v1', 'oDC.xlsx')
    mounted = await mount(createElement(One))
    expect(chosenIn('one')).toBe('oJF.xlsx')
    await mounted.unmount()
    const two = oligoTablesApi([OJF, ODC])
    function Two() {
      const { chosen } = useChosenOligoList(two)
      return createElement('output', { 'data-chosen': 'two' }, chosen?.name ?? 'none')
    }
    localStorage.setItem('seqeditor.customCloning.ownOligoList.v1', 'gone.xlsx')
    mounted = await mount(createElement(Two))
    expect(chosenIn('two')).toBe('none')
  })
})

describe('the windows that cannot be mounted here are wired to the one function', () => {
  const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
  const view = read('CloningView.tsx')
  const result = read('PlanResult.tsx')
  const design = read('../pcr/RegionDesignView.tsx')

  it('Custom cloning renames the plan by the chosen list, once, and hands the same names to the result, where a list-named oligo is read-only', () => {
    expect(view).toMatch(/const \{ chosen: chosenList \} = useChosenOligoList\(tables\)/)
    expect(view).toMatch(/const chosenListNames = useMemo\(\(\) => listNamesByBases\(chosenList\?\.parse\.oligos\), \[chosenList\]\)/)
    // the names of the chosen list reach the window through useSavedChoices, which keeps a window opened from a file to the names of its file until the user chooses a list in it (cloningDocument.ts namesOfWindow)
    expect(view).toMatch(/names: storedNames,\s*listNames: chosenListNames,/)
    expect(view).toMatch(/applyPrimerNames\(basePlan, primerNames, listNames, activeOligos\)/)
    expect(view).toMatch(/listNames=\{listNames\} onRenamePrimer=\{renamePrimer\}/)
    // existing (when held locally) first, then the oligo the list names (no field), then the field
    expect(result).toMatch(/\{existingLocal \? \([\s\S]*?\) : isNamedByList\(p\.sequence, listNames\) \? \(\s*<OligoNameFromList name=\{p\.name\} listName=\{chosen\?\.name\} \/>\s*\) : \(\s*<PrimerNameField/)
    expect(result).toMatch(/const unwritten = oligosMissingFromList\(copyOrAddOligos, chosen\?\.parse\.oligos\)\.length/)
  })

  it('the Design part of the PCR window asks the same function for the name of a primer, and shows an oligo the list names read-only', () => {
    expect(design).toMatch(/const listNames = useMemo\(\(\) => listNamesByBases\(chosen\?\.parse\.oligos\), \[chosen\]\)/)
    expect(design).toMatch(/name: ownPrimerName\(p\.sequence, names, listNames, p\.existingName\) \|\| defaultName\(p\),/)
    expect(design).toMatch(/\) : isNamedByList\(r\.p\.sequence, listNames\) \? \(\s*<OligoNameFromList name=\{r\.name\} listName=\{chosen\?\.name\} \/>\s*\) : \(\s*<PrimerNameField/)
    expect(design).toMatch(/unwritten: oligosMissingFromList\(newOligos, chosen\?\.parse\.oligos\)\.length/)
    // no second way to look a name up
    expect(design).not.toMatch(/cleanPrimerName\(names\[/)
  })

  it('the choice of the list is read from its store in every window: no copy of it in state', () => {
    const chooser = read('OligoListChooser.tsx')
    expect(chooser).toMatch(/useSyncExternalStore\(ownListStore\.subscribe, ownListStore\.read, ownListStore\.read\)/)
    expect(chooser).not.toMatch(/useState\(\(\) => readString\(OWN_LIST_KEY/)
  })
})
