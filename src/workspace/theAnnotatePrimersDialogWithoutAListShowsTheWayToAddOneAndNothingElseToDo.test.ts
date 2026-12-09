// UI prototype P8: the Annotate primers dialog without an oligo list showed "Oligo lists: none" as a dropdown-looking button, the match radios and a grey Annotate button;
// the only door was the menu behind that button. Now the dialog shows the way in directly (the blue Add oligo table…, the format of a list) and the settings of the search appear with the first list.
// A source guard: the dialog reaches the OVE store, whose css the node tests cannot load (the same reason as docs/SeqEditor_UX-Contract.md U15's guard).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/\r\n/g, '\n')
const dialog = read('AnnotatePrimersDialog.tsx')

describe('the Annotate primers dialog while no oligo list is loaded', () => {
  it('shows the shared empty state (the way to add a list, with a sentence of what the dialog does with it), and the lists button only once there are lists', () => {
    expect(dialog).toMatch(/\{tables\.length === 0 \? \(\s*<OligoListsStart api=\{oligos\} what="Searches the oligo tables for oligos that bind the sequence and annotates them as primers\." \/>\s*\) : \(\s*<div>\s*<OligoListsButton api=\{oligos\} \/>/)
  })

  it('the settings of the search (match mode) wait for the first list, so the empty dialog shows one thing to do', () => {
    expect(dialog).toMatch(/\{tables\.length > 0 && \(\s*<div( data-tour="[a-z-]+")? style=\{\{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 14px', fontSize: 13 \}\}>\s*<span style=\{\{ opacity: 0\.75 \}\}>Match:<\/span>/)
  })

  it('the empty state is the shared component whose blue button is the existing add button, not a button of the dialog', () => {
    const start = read('OligoListsStart.tsx')
    expect(start).toMatch(/<OligoTableAddButtons api=\{api\} primary \/>/)
    expect(dialog).not.toMatch(/pickFilesNatively|useOligoFilePicking|<OligoTableAddButtons/) // the dialog adds no list itself
  })
})

// UI prototype R61: the blue of the dialog moves with its state. No list: the blue is Add oligo table… (the empty state above); lists and something to write: Annotate N primers; the Annotate
// button is the ordinary look while it cannot act (it was blue and grey-blue at once), and the removal of truncated annotations and Cancel are never blue.
describe('the blue of the Annotate primers dialog', () => {
  it('the Annotate button is blue only while it can act', () => {
    expect(dialog).toMatch(/className=\{stepButton\(button\.reason === undefined, false\)\}(\s+data-tour="[a-z-]+")?\s+disabled=\{button\.reason !== undefined\}/)
    expect(dialog).not.toMatch(/className="bp3-button bp3-intent-primary"/)
  })

  it('the range choice (selection | whole sequence) is the pressed segment button, never blue: no literal blue is left in the dialog', () => {
    expect(dialog).toContain('className={segmentButtonClass(!wholeSequence)}')
    expect(dialog).toContain('className={segmentButtonClass(wholeSequence)}')
    expect(dialog).not.toMatch(/bp3-intent-primary/)
  })

  it('Remove (truncated annotations) and Cancel keep the ordinary look', () => {
    expect(dialog).toMatch(/<button type="button" className="bp3-button bp3-small" style=\{\{ whiteSpace: 'nowrap', flexShrink: 0 \}\} onClick=\{doRemoveIncomplete\}>/)
    expect(dialog).toMatch(/<button type="button" className="bp3-button" onClick=\{onClose\}>/)
  })
})
