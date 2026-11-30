// UI prototype (28.11.2026, project rules, deferred item 2 of the primers review): the start screen is search first; the oligo table is the one other thing a new user sets up once.
//   no folder, no table .. the numbered steps end with the optional step, the small gold "Add oligo table…" with its hint
//   a table exists ....... no step: a row "Oligo tables" like the "Folder" row, one chip per table and a quiet "Add oligo table…" (normal look, gold icon)
//   a folder, no table ... the optional step with the small gold "Add oligo table…" as the invitation, below the name field, which stays the most prominent element
// The screen reaches the Quick-open context, which the node tests do not provide: source guards for its conditions, a render of the row.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import OligoListsRow from './OligoListsRow'
import OligoTablePicker from './OligoTablePicker'
import { listOf, oligoTablesApi } from '../io/oligoTablesApiForTests'

const screen = readFileSync(join(__dirname, 'WorkspaceEmptyState.tsx'), 'utf8').replace(/\r\n/g, '\n')
const row = (api = oligoTablesApi()) => renderToStaticMarkup(createElement(OligoListsRow, { api }))
const buttonsOf = (markup: string) => [...markup.matchAll(/<button[^>]*class="([^"]*)"[^>]*>(.*?)<\/button>/g)].map((m) => ({ cls: m[1], text: m[2] }))

describe('the oligo tables row of the start screen', () => {
  it('while no table exists it is the label and the small gold "Add oligo table…"', () => {
    const m = row()
    expect(m).toContain('aria-label="Oligo tables"')
    expect(m).toContain('>Oligo tables</span>')
    expect(buttonsOf(m)).toEqual([{ cls: 'bp3-button bp3-icon-folder-new bp3-small app-data-link', text: 'Add oligo table…' }])
    expect(m).toContain('title="Accepted formats: .xlsx, .csv, .tsv. Required columns: Oligo Name, Sequence. Added tables persist between sessions."')
  })

  it('with tables each is a chip with its oligo count and a ×, and the add button takes the quiet look (gold icon only)', () => {
    const m = row(oligoTablesApi([listOf('oDC.xlsx', 214), listOf('oJF.xlsx', 1200)]))
    expect(m).toContain('>oDC.xlsx</span><span')
    expect(m).toContain('>214</span>')
    expect(m).toContain('>1200</span>')
    expect(m).toContain('aria-label="Remove oDC.xlsx"')
    expect(m).toContain('aria-label="Remove oJF.xlsx"')
    const add = buttonsOf(m).find((b) => b.text === 'Add oligo table…')
    expect(add?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link--linked')
    expect(m).not.toContain('bp3-intent-') // the start screen's blue is the folder or the name field, never a list
  })

  it('a list that is switched off is dimmed and struck through; one whose file could not be read says "not read" beside its name (not a 0 that reads as an empty list) and why in the tooltip', () => {
    const m = row(oligoTablesApi([listOf('off.xlsx', 5, { active: false }), listOf('gone.xlsx', 0, { readError: 'The file is not at C:\\lab\\gone.xlsx.' })]))
    expect(m).toContain('line-through')
    expect(m).toContain('title="off.xlsx · 5 oligos (not searched)"')
    expect(m).toContain('title="gone.xlsx: The file is not at C:\\lab\\gone.xlsx."')
    expect(m).toContain('>not read</span>')
    expect(m).toContain('>5</span>') // the count of a list that was read stays a count
  })

  it('the chips only name the lists: the switch lives in the menu of the oligo-lists button (the picker), where the same chip carries it', () => {
    const lists = oligoTablesApi([listOf('oDC.xlsx', 9)])
    expect(row(lists)).not.toContain('type="checkbox"')
    const picker = renderToStaticMarkup(createElement(OligoTablePicker, { api: lists }))
    expect(picker).toContain('type="checkbox"')
    expect(picker).toContain('aria-label="Search oDC.xlsx"')
  })

  it('while a table is being read the add button waits and says why', () => {
    const m = row(oligoTablesApi([], { busy: true }))
    expect(m).toContain('disabled=""')
    expect(m).toContain('title="A table is being read."')
  })
})

describe('the start screen', () => {
  // Revised with UI prototype f (29.11.2026): the numbered steps are back and dynamic (startScreenSteps.ts); the oligo list is the optional
  // last step while there is none, and a done step leaves the list.
  it('invites the oligo table as an optional numbered step, only while there is none', () => {
    expect(screen).toMatch(/const oligoStep = \(\s*<div className="app-start__step app-start__step--row">\s*<DataLinkButton what="oligo table" size="small"/)
    expect(screen).toContain('<li key={step}>{oligoStep}</li>')
    expect(screen).toContain('(optional; .xlsx, .csv or .tsv)')
    expect(screen).toContain('const noList = oligos.tables.length === 0')
    expect(screen).toContain('hasList: !noList')
  })

  it('shows the row only once a list exists; the gold button of the step is small, stands in the step (not in the row of buttons below it) and is never blue', () => {
    expect(screen).toContain('{!noList && <OligoListsRow api={oligos} />}')
    expect(screen).toMatch(/<DataLinkButton what="oligo table" size="small" onClick=\{addList\.pick\}/)
    expect(screen.match(/what="oligo table"/g)?.length).toBe(1)
    expect(screen.indexOf('what="oligo table"')).toBeLessThan(screen.indexOf('<div className="app-start__buttons">'))
    expect(screen).not.toMatch(/what="oligo table"[^>]*\bnext\b/)
  })

  it('the lists are the shared set (one hook for every window), not a copy of the screen', () => {
    expect(screen).toContain('useOligoTables(true)')
    expect(screen).toContain("import OligoListsRow from './OligoListsRow'")
  })
})
