// Guard for issue #212 ("VRMN01000003.1 laedt so langsam", 2 309 885 bp, 1070 CDS): a new window's own settings (cut-site filter,
// translations off, Sequence Map first, char width) are put in place BEFORE its sequence is handed to OVE. OVE computes what it draws
// inside that dispatch; with the settings applied afterwards, the first pass ran on OVE's defaults: an empty enzyme filter read as
// "every enzyme" (353 scanned over the construct) and the CDS translations on. Measured in the built app on the NCBI record:
// 11 035 ms to open before, 793 ms after (dev/harness/large-sequence-open-profile-hidden-window.mjs).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = readFileSync(resolve(__dirname, 'Workspace.tsx'), 'utf8')
const body = (start: string, end: string) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)))

describe('a new window gets its settings before its sequence (issue #212)', () => {
  const prepare = body('const prepareWindow = ', 'const afterLoad = ')

  it('prepareWindow sets the filter, the translations, the panel and the char width', () => {
    for (const call of ['showSequenceMapFirst(id)', 'resetTranslationsToDefault(id)', 'setCharWidth(', 'seedFilterForEditor(id']) expect(prepare).toContain(call)
  })

  it('afterLoad no longer sets them (they would come after the first pass)', () => {
    const after = body('const afterLoad = ', 'patch(id, { title })')
    for (const call of ['showSequenceMapFirst(', 'resetTranslationsToDefault(', 'seedFilterForEditor(']) expect(after).not.toContain(call)
  })

  it('a file: prepareWindow runs before openFile hands the sequence over', () => {
    const at = src.indexOf('prepareWindow(id, file.name, opts?.enzymes)')
    expect(at).toBeGreaterThan(0)
    // the window's slice is made editable just before, and the file is parsed and handed over after
    const made = src.lastIndexOf('updateEditor(store, id, { readOnly: false })', at)
    expect(made).toBeGreaterThan(0)
    expect(src.slice(made, at)).not.toContain('openFile(')
    expect(src.indexOf('openFile(', at)).toBeGreaterThan(at)
  })

  it('a new empty sequence is prepared as well', () => {
    expect(body('const newSequence = ', 'afterLoad(id, ')).toContain("prepareWindow(id, 'Untitled sequence')")
  })
})
