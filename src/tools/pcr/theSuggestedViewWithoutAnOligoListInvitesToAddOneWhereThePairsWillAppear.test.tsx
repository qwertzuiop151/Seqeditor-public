// UI prototype P1: the Suggested view used to render NOTHING while no oligo list gave oligos; "Oligo lists: none" in the header was the only sign. Now the body states what
// the view does with a list, offers the blue "Add oligo table…" (the next required step), the folder as the grey alternative, the format of a list, and the view that needs no list.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SuggestedWithoutOligos from './SuggestedWithoutOligos'
import { listOf, oligoTablesApi } from '../../io/oligoTablesApiForTests'
import { oligoListsButtonLabel } from '../../workspace/OligoListsButton'
import { oligoListsStatus, unreadableListsLine } from '../../io/oligoListsState'
import { OLIGO_LIST_FORMAT } from '../../workspace/OligoTablePicker'

const render = (api = oligoTablesApi()) => renderToStaticMarkup(createElement(SuggestedWithoutOligos, { tables: api, onDesign: () => undefined }))
/** The attributes and text of the button whose visible text starts with `label`. */
const button = (markup: string, label: string) => {
  const m = [...markup.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].find((x) => x[2].replace(/<[^>]*>/g, '').startsWith(label))
  return m ? { attrs: m[1], text: m[2].replace(/<[^>]*>/g, '') } : null
}

describe('the Suggested view while no oligo list is loaded', () => {
  it('says what the view does with a list and offers the lists as the next step, not a blank body', () => {
    const markup = render()
    expect(markup).toContain('Searches the oligo tables for primer pairs that amplify the selected region.')
    expect(markup).toContain(OLIGO_LIST_FORMAT)
    expect(OLIGO_LIST_FORMAT).toBe('Accepted formats: .xlsx, .csv, .tsv. Required columns: Oligo Name, Sequence. Added tables persist between sessions.')
  })

  it('"Add oligo table…" is THE blue button (the next required step), "Add folder…" and the way out are ordinary buttons', () => {
    const markup = render()
    const add = button(markup, 'Add oligo table')
    const folder = button(markup, 'Add folder')
    const design = button(markup, 'Design primers for this region')
    expect(add?.attrs).toContain('bp3-intent-primary')
    expect(folder?.attrs).not.toContain('bp3-intent-')
    expect(design?.attrs).not.toContain('bp3-intent-')
    expect(markup.match(/bp3-intent-primary/g)?.length).toBe(1) // only the ONE next step is blue
  })

  it('the header button names the action while no list is loaded, and the lists once there are some', () => {
    expect(oligoListsButtonLabel(oligoTablesApi())).toBe('Add oligo table…')
    expect(oligoListsButtonLabel(oligoTablesApi([listOf('oDC.xlsx', 214)]))).toBe('Oligo tables: oDC.xlsx (214)')
  })

  it('a list that is being read, switched off or without oligos each says so in one line, and shows no add buttons', () => {
    const reading = render(oligoTablesApi([listOf('a.xlsx', 0)], { reading: true }))
    expect(reading).toContain('Reading the oligo tables from their files.')
    const off = render(oligoTablesApi([listOf('a.xlsx', 5, { active: false })]))
    expect(off).toContain('All oligo tables are switched off. Switch on a table in the Oligo tables menu.')
    const empty = render(oligoTablesApi([listOf('a.xlsx', 0)]))
    expect(empty).toContain('The oligo tables contain no oligos. Required columns: Oligo Name, Sequence.')
    for (const markup of [reading, off, empty]) expect(markup).not.toContain('<button')
  })
})

describe('the status of the oligo lists, one answer for every window', () => {
  it('none / off / reading / empty / ready', () => {
    expect(oligoListsStatus(oligoTablesApi())).toBe('none')
    expect(oligoListsStatus(oligoTablesApi([listOf('a', 3, { active: false })]))).toBe('off')
    expect(oligoListsStatus(oligoTablesApi([listOf('a', 0)], { reading: true }))).toBe('reading')
    expect(oligoListsStatus(oligoTablesApi([listOf('a', 0)]))).toBe('empty')
    expect(oligoListsStatus(oligoTablesApi([listOf('a', 3)]))).toBe('ready')
  })

  it('a list whose file could not be read is named with the reason; the others keep the search, and the line says so', () => {
    const bad = listOf('oJF.xlsx', 0, { readError: 'The file is not at C:\\x\\oJF.xlsx.' })
    expect(unreadableListsLine(oligoTablesApi([listOf('oDC.xlsx', 10), bad]))).toBe('oJF.xlsx: The file is not at C:\\x\\oJF.xlsx. The search uses the other tables only.')
    expect(unreadableListsLine(oligoTablesApi([bad]))).toBe('oJF.xlsx: The file is not at C:\\x\\oJF.xlsx.')
    expect(unreadableListsLine(oligoTablesApi([listOf('oDC.xlsx', 10)]))).toBeNull()
    // a list that is switched off is not searched, so its file does not matter
    expect(unreadableListsLine(oligoTablesApi([listOf('oDC.xlsx', 10), { ...bad, active: false }]))).toBeNull()
  })
})
