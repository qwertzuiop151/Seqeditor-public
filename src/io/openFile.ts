// Single file-open path, shared by the "Open" button and drag-drop (author bug
// 2026-07-12: intercepting only the .sbd drop left OVE's native dropzone overlay
// stuck; we now own EVERY file drop through this one function).
//
// The decoding itself lives in ./parseSequenceFile, which is free of the OVE store graph so it can
// be tested directly. This module is only the editor-facing half: parse, write into the editor,
// toast on failure. Re-exports the parse API so existing importers keep one entry point.

import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { EDITOR_NAME } from '../editor/constants'
import { parseSequenceFile, annotationsMovedOnOpen, annotationsMovedMessage, type ParseOptions } from './parseSequenceFile'
import { fileErrorText } from './fileErrorText'

export { parseSequenceFile, MAX_SEQUENCE_FILE_BYTES } from './parseSequenceFile'
export type { ParsedSequence } from './parseSequenceFile'

/** The notice for annotations a .sbd holds without a location; says what was tested: a record with no segment. */
export function annotationsWithoutLocationMessage(names: string[]): string {
  const named = names.map((n) => n || '(unnamed)')
  const shown = named.slice(0, 8).join(', ') + (named.length > 8 ? `, and ${named.length - 8} more` : '')
  return `${names.length} annotation${names.length === 1 ? '' : 's'} in the file ${names.length === 1 ? 'has' : 'have'} no location and ${names.length === 1 ? 'is' : 'are'} not shown: ${shown}.`
}

export async function openFile(file: File, onLoaded?: () => void, editorName: string = EDITOR_NAME, parse: ParseOptions = {}): Promise<void> {
  try {
    const sequenceData = await parseSequenceFile(file, parse)
    updateEditor(store, editorName, { sequenceData })
    // audit finding F4: annotations the parser had to move into the sequence are named, not moved in silence
    const moved = annotationsMovedOnOpen(sequenceData)
    if (moved.length) window.toastr?.warning(annotationsMovedMessage(moved, String(sequenceData.sequence ?? '').length), 'Annotations outside the sequence')
    // A .sbd can hold annotations WITHOUT a location (a record with no segment, sbdBinary.ts). They cannot be drawn; they are named, not dropped in silence.
    const unlocated = (sequenceData as { unlocated?: { name: string }[] }).unlocated ?? []
    if (unlocated.length) window.toastr?.warning(annotationsWithoutLocationMessage(unlocated.map((u) => u.name)), 'Annotations without a location')
    onLoaded?.()
  } catch (err) {
    window.toastr?.error(fileErrorText(err, 'read'), 'Open failed')
  }
}
