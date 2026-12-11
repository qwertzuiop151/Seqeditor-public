// UI prototype P5: Number oligos and Add to oligo tables (Custom cloning's Oligos section, the Design view of the PCR window) answered a click without a list, or with two lists and none chosen,
// with an orange message that vanished after seconds ("Choose the oligo table first."); nothing near the buttons said that a choice was required. Now the step the window is at is one pure answer, the
// line that says what is missing stands beside the list tiles, and the buttons that cannot act are disabled with the same sentence as their tooltip. NOT built: the Oligos table unfolded by default
// (03.11.2026, in his words: "standardmaessig zugeklappt"): the section still starts folded, which planResultActions.test.ts pins.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import OligoListChooser from './OligoListChooser'
import { oligoAddBlockedLine, oligoAddButtonCanAct, oligoListButtonsCanAct, oligoStepLine, oligoStepOf } from './oligoStep'
import { listOf, oligoTablesApi } from '../../io/oligoTablesApiForTests'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')

describe('the step of the chain Number oligos -> Add to oligo tables', () => {
  const base = { fileLists: 2, chosen: true, newOligos: 4, unnamed: 4, unwritten: 4 }
  it('with nothing new there is nothing to do, whatever else holds', () => {
    expect(oligoStepOf({ ...base, newOligos: 0 })).toBe('done')
    expect(oligoStepOf({ ...base, newOligos: 0, fileLists: 0, chosen: false })).toBe('done')
  })

  it('no list file: add one; list files and none chosen: choose; chosen: number the oligos, then add them', () => {
    expect(oligoStepOf({ ...base, fileLists: 0, chosen: false })).toBe('add-list')
    expect(oligoStepOf({ ...base, chosen: false })).toBe('choose-list')
    expect(oligoStepOf(base)).toBe('number')
    expect(oligoStepOf({ ...base, unnamed: 0 })).toBe('add')
    // every new oligo is named and the chosen list holds it (written by the last press): nothing is left, although the plan still counts the oligos as new
    expect(oligoStepOf({ ...base, unnamed: 0, unwritten: 0 })).toBe('done')
    // a new oligo the list holds already but that still has the planners' name is numbered (named after the list's entry) before the chain is done
    expect(oligoStepOf({ ...base, unnamed: 1, unwritten: 0 })).toBe('number')
  })

  const ctx = { newOligos: 4, listName: 'oJF.xlsx', subject: 'plan' } as const
  it('the line says what is missing for the two blocked steps and nothing while the buttons can act; the buttons act only with a list chosen and something to write', () => {
    expect(oligoStepLine('choose-list', ctx)).toBe('Choose an oligo table.')
    expect(oligoStepLine('add-list', ctx)).toBe('An oligo table file is required to number oligos and add them to a table.')
    for (const s of ['number', 'add'] as const) expect(oligoStepLine(s, ctx)).toBeNull()
    expect(['add-list', 'choose-list', 'done', 'number', 'add'].map((s) => oligoListButtonsCanAct(s as never))).toEqual([false, false, false, true, true])
    // issue #239: Add to oligo tables is blocked while unnumbered default names remain, with an explicit reason
    expect(['add-list', 'choose-list', 'done', 'number', 'add'].map((s) => oligoAddButtonCanAct(s as never))).toEqual([false, false, false, false, true])
    expect(oligoAddBlockedLine('number', ctx)).toBe('Number or name the new oligos before adding them to a table.')
    expect(oligoAddBlockedLine('add', ctx)).toBeNull()
  })

  // 29.11.2026: with every new oligo named and in the chosen list both buttons were disabled and said NOTHING, so that the window looked broken
  it('a finished chain says why it is finished, in the one of its two ways that holds, with the name of the list and the word of the window', () => {
    expect(oligoStepLine('done', ctx)).toBe('Every new oligo has its name and is in oJF.xlsx.')
    expect(oligoStepLine('done', { ...ctx, listName: 'oDC_oligo_list_neu1.xlsx' })).toBe('Every new oligo has its name and is in oDC_oligo_list_neu1.xlsx.')
    expect(oligoStepLine('done', { ...ctx, newOligos: 0 })).toBe('The plan has no new oligo to number.')
    expect(oligoStepLine('done', { ...ctx, newOligos: 0, subject: 'design' })).toBe('The design has no new oligo to number.')
    // no list at all and nothing new: the chain is done by the first way, and the sentence does not need a list
    expect(oligoStepLine('done', { newOligos: 0, listName: undefined, subject: 'plan' })).toBe('The plan has no new oligo to number.')
  })
})

describe('the chooser of the list says what is missing beside the tiles', () => {
  const ctx = { newOligos: 4, listName: 'oJF.xlsx', subject: 'plan' } as const
  const render = (api: ReturnType<typeof oligoTablesApi>, step: Parameters<typeof oligoStepLine>[0], standalone = false, context: Parameters<typeof oligoStepLine>[1] = ctx) => {
    const fileLists = api.tables.filter((t) => !t.folder)
    return renderToStaticMarkup(createElement(OligoListChooser, { tables: api, fileLists, chosen: undefined, chooseList: () => undefined, standalone, step, line: oligoStepLine(step, context) }))
  }

  it('two lists and none chosen: the tiles and the line "Choose an oligo table."', () => {
    const markup = render(oligoTablesApi([listOf('oDC.xlsx', 5), listOf('oJF.xlsx', 5)]), 'choose-list')
    expect(markup).toContain('oDC.xlsx')
    expect(markup).toContain('oJF.xlsx')
    expect(markup).toContain('Choose an oligo table.')
  })

  it('no list file: the line and the blue Add oligo table… in the row, in the Design view too (it showed nothing there)', () => {
    for (const standalone of [false, true]) {
      const markup = render(oligoTablesApi(), 'add-list', standalone)
      expect(markup).toContain('An oligo table file is required to number oligos and add them to a table.')
      expect(markup).toMatch(/<button[^>]*bp3-intent-primary[^>]*>Add oligo table…<\/button>/)
    }
  })

  it('every new oligo named and in the chosen list: the tiles and the sentence that says so, beside them', () => {
    const markup = render(oligoTablesApi([listOf('oDC.xlsx', 5), listOf('oJF.xlsx', 5)]), 'done')
    expect(markup).toContain('oDC.xlsx')
    expect(markup).toContain('Every new oligo has its name and is in oJF.xlsx.')
  })

  it('nothing new in the plan: the sentence beside the tiles says that', () => {
    const markup = render(oligoTablesApi([listOf('oJF.xlsx', 5)]), 'done', false, { ...ctx, newOligos: 0 })
    expect(markup).toContain('The plan has no new oligo to number.')
  })

  it('a list that is chosen and numbered or not: no line', () => {
    const markup = render(oligoTablesApi([listOf('oDC.xlsx', 5)]), 'number')
    expect(markup).not.toContain('Choose an oligo table.')
    expect(markup).not.toContain('An oligo table file is required')
  })
})

describe('both windows hand the step to the chooser and block the buttons by it', () => {
  for (const [name, file] of [['Custom cloning (Oligos section)', 'PlanResult.tsx'], ['PCR Design', '../pcr/RegionDesignView.tsx']] as const) {
    it(`${name}: the two list buttons are disabled by the step and say the line as their tooltip; Copy needs no list`, () => {
      const src = read(file)
      expect(src).toMatch(/onClick=\{numberOligos\} disabled=\{!listButtonsAct \|\| working\} title=\{stepLine \?\? undefined\}/)
      expect(src).toMatch(/onClick=\{addToTables\} disabled=\{!canAdd \|\| working\} title=\{addLine \?\? undefined\}/)
      expect(src).toMatch(/onClick=\{\(\) => void copyOligos\(\)\}/)
      // the sentence is made ONCE from the step, the number of new oligos, the chosen list's name and the word of the window, and stands beside the tiles as well as on the two buttons
      expect(src).toMatch(/const stepLine = oligoStepLine\(step, \{ newOligos: newOligos\.length, listName: chosen\?\.name, subject: ('plan'|'design'|family \? 'family' : 'plan') \}\)/)
      expect(src).toMatch(/step=\{step\} line=\{stepLine\}/)
    })
  }
})
