// UI prototype G1 over the primers and cloning area (28.11.2026): every button through which the user's own oligo list comes in is the one shared data-link button
// (src/ui/DataLinkButton.tsx): gold while no list exists (the invitation), the normal look with a gold icon once there is one (the gold fill must not outshine the
// window), blue where adding the list is the one next required step (#61, blue wins), and the header button, which only opens a menu, stays a normal button with the gold icon while
// no list exists. The wording is "Add oligo table…" / "Add table…", "Add folder…", "Add file…"; the label is `Add <what>…`, one definition.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OligoTableAddButtons } from './OligoTablePicker'
import { OligoListsNotice } from './OligoListsStart'
import { oligoListsButtonClass, oligoListsButtonLabel } from './OligoListsButton'
import { listOf, oligoTablesApi } from '../io/oligoTablesApiForTests'

type Api = ReturnType<typeof oligoTablesApi>
/** Every button of the markup with its class list and visible text. */
const buttons = (markup: string) => [...markup.matchAll(/<button[^>]*class="([^"]*)"[^>]*>(.*?)<\/button>/g)].map((m) => ({ cls: m[1], text: m[2].replace(/<[^>]*>/g, '') }))
const find = (markup: string, label: string) => buttons(markup).find((b) => b.text === label)
const addButtons = (api: Api, props: { primary?: boolean; compact?: boolean } = {}) => renderToStaticMarkup(createElement(OligoTableAddButtons, { api, ...props }))

describe('the add buttons of the oligo tables', () => {
  it('while no list exists both are the gold invitation, with the folder-plus icon and the one wording', () => {
    const m = addButtons(oligoTablesApi())
    expect(find(m, 'Add oligo table…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link')
    expect(find(m, 'Add folder…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link')
    expect(find(m, 'Rescan')).toBeUndefined() // nothing to read again yet
  })

  it('as the next required step of a window ("primary") the table button is blue, in the full size, and keeps its icon and label; the folder button beside it is the quiet one (normal look, gold icon)', () => {
    const m = addButtons(oligoTablesApi(), { primary: true })
    expect(find(m, 'Add oligo table…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-intent-primary')
    expect(find(m, 'Add folder…')?.cls).toBe('bp3-button bp3-icon-folder-new app-data-link--linked')
    expect(m.match(/bp3-intent-primary/g)?.length).toBe(1)
    expect(m).not.toMatch(/app-data-link[ "]/) // no gold fill next to the blue button: it would take the eye from the next step
  })

  it('beside the list tiles of a window ("primary" and "compact") it keeps the small size', () => {
    const m = addButtons(oligoTablesApi(), { primary: true, compact: true })
    expect(find(m, 'Add oligo table…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small bp3-intent-primary')
    expect(find(m, 'Add folder…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link--linked')
  })

  it('once a list exists the link is there: normal look with the gold icon only, "Add table…", and the Rescan of the lists', () => {
    const m = addButtons(oligoTablesApi([listOf('oDC.xlsx', 5)]))
    expect(find(m, 'Add table…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link--linked')
    expect(find(m, 'Add folder…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link--linked')
    expect(find(m, 'Rescan')?.cls).toContain('bp3-icon-refresh')
    expect(m).not.toMatch(/app-data-link[ "]/)
    expect(m).not.toContain('bp3-intent-')
  })

  it('while a table is being read both wait, with the reason as the tooltip', () => {
    const m = addButtons(oligoTablesApi([], { busy: true }))
    expect(m.match(/disabled=""/g)?.length).toBe(2)
    expect(m.match(/title="A table is being read\."/g)?.length).toBe(2)
  })
})

describe('the line about a list whose file could not be read', () => {
  const gone = listOf('oJF.xlsx', 0, { readError: 'The file is not at C:\\lab\\oJF.xlsx.' })
  const notice = (api: Api) => renderToStaticMarkup(createElement(OligoListsNotice, { api }))

  it('offers "Add file…" as a small gold data-link button, never blue (the search goes on without the file, so it is not the one next step)', () => {
    const m = notice(oligoTablesApi([listOf('oDC.xlsx', 9), gone]))
    expect(find(m, 'Add file…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link')
    expect(m).not.toContain('bp3-intent-')
  })

  it('also when no other list is left to search (still gold: another button of the window may be the blue one)', () => {
    const m = notice(oligoTablesApi([gone]))
    expect(find(m, 'Add file…')?.cls).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link')
  })
})

describe('the header button of the oligo tables', () => {
  it('while no list exists it is the action, a normal button with the gold folder-plus icon', () => {
    const none = oligoTablesApi()
    expect(oligoListsButtonLabel(none)).toBe('Add oligo table…')
    expect(oligoListsButtonClass(none)).toBe('bp3-button bp3-icon-folder-new bp3-small app-data-link--linked')
    expect(oligoListsButtonClass(none)).not.toContain('bp3-intent-')
  })

  it('with lists it is the plain small button that names the lists, without the icon', () => {
    const some = oligoTablesApi([listOf('oDC.xlsx', 214)])
    expect(oligoListsButtonLabel(some)).toBe('Oligo tables: oDC.xlsx (214)')
    expect(oligoListsButtonClass(some)).toBe('bp3-button bp3-small')
  })
})
