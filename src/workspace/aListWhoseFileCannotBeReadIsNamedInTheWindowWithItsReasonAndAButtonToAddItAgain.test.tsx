// UI prototype P7: a remembered oligo list whose file is gone gave a button text cut off at "…(not…", the search went on with the other lists in silence, and the problem went
// only to the error log. Now the window says it in a line with the reason, says which lists the search uses, and offers to add the file again.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OligoListsNotice } from './OligoListsStart'
import { listOf, oligoTablesApi } from '../io/oligoTablesApiForTests'

const render = (api: ReturnType<typeof oligoTablesApi>) => renderToStaticMarkup(createElement(OligoListsNotice, { api }))
const gone = (name: string) => listOf(name, 0, { readError: `The file is not at C:\\lab\\${name}.` })

describe('the line about a list that could not be read', () => {
  it('names the table, gives the reason, says the search uses the other tables, and offers to add the file again', () => {
    const markup = render(oligoTablesApi([listOf('oDC_oligo_list.xlsx', 216), gone('oJF_oligo_list.xlsx')]))
    expect(markup).toContain('role="status"')
    expect(markup).toContain('oJF_oligo_list.xlsx: The file is not at C:\\lab\\oJF_oligo_list.xlsx. The search uses the other tables only.')
    expect(markup).toMatch(/<button[^>]*>Add file…<\/button>/)
  })

  it('with no table left that gives oligos, the line is the reason alone (there is no "other tables" to name)', () => {
    const markup = render(oligoTablesApi([gone('oJF_oligo_list.xlsx')]))
    expect(markup).toContain('oJF_oligo_list.xlsx: The file is not at C:\\lab\\oJF_oligo_list.xlsx.')
    expect(markup).not.toContain('The search uses the other tables only.')
  })

  it('shows nothing while every searched list was read, and nothing for a list that is switched off', () => {
    expect(render(oligoTablesApi([listOf('oDC.xlsx', 5)]))).toBe('')
    expect(render(oligoTablesApi([listOf('oDC.xlsx', 5), { ...gone('oJF.xlsx'), active: false }]))).toBe('')
  })

  it('the button is not a blue button (the file is not the next required step of a search that goes on without it)', () => {
    const markup = render(oligoTablesApi([listOf('oDC.xlsx', 5), gone('oJF.xlsx')]))
    expect(markup).not.toContain('bp3-intent-')
  })
})
