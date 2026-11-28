// The Codon window rendered to static markup, for the tests that read what it prints: the payload the Codon tool hands it for a sequence and a selection (with the coding read of the feature the selection
// lies in, where there is one), the markup of the window for a payload, and the markup as the text a reader sees. The test that imports this file stands in the editor store (ove/selectors) and the enzyme
// picker (AvoidSitesPicker) with vi.mock, because they pull in the editor's stylesheet, which the node run cannot load.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CodonView, { type CodonPayload } from './CodonView'
import { codingReadOfSelection } from './codingWindow'

export const payloadOf = (sequence: string, selection: { start: number; end: number } | null, features?: Record<string, unknown>): CodonPayload => {
  const read = selection && features ? codingReadOfSelection(sequence, selection, features) : null
  return {
    inputSequence: read ? read.inputSequence : selection ? sequence.slice(selection.start, selection.end + 1) : sequence,
    docTitle: 'pX',
    editorName: 'doc-1',
    selection,
    seqLen: sequence.length,
    ...(read ? { coding: read.coding } : {}),
  }
}
export const render = (payload: CodonPayload) => renderToStaticMarkup(createElement(CodonView, { payload, api: {} as never }))
export const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
