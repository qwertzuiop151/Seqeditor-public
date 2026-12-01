// 01.12.2026, his decision: the module that was called "Golden Gate assembly" is called "Modular cloning", because the system is chosen in the window (GreenGate, GreenBraid, the common syntax of Golden Gate, or one
// of the user's own) and the name of one system did not fit the module. What the user reads changes; what a pinned module and a saved file rely on does not: the id `golden-gate`, the kind of its windows and
// the file type `.seqgoldengate`. A user who looks for it by the old name still finds it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { goldenGateTool } from './goldenGateTool'
import { MODULAR_CLONING_TITLE } from './moduleName'
import { TOOL_DOCUMENT_FILES, toolDocumentFileOfKind } from '../../workspace/toolDocuments'
import { MODULE_INFO } from '../../workspace/moduleCatalog'
import { GOLDEN_GATE_SYSTEM } from './overhangSystems'

describe('the module of the assembly window', () => {
  it('is called Modular cloning in the tool list and in the title of a new window', async () => {
    expect(MODULAR_CLONING_TITLE).toBe('Modular cloning')
    expect(goldenGateTool.label).toBe('Modular cloning')
    expect((await goldenGateTool.run({ editorName: '', sequence: '', circular: false, selection: null, docTitle: '', openSequences: [] }))?.title).toBe('Modular cloning')
  })

  it('keeps the ids that a pinned module and a saved file rely on', () => {
    expect(goldenGateTool.id).toBe('golden-gate')
    expect(goldenGateTool.resultKind).toBe('golden-gate')
    expect(Object.keys(MODULE_INFO)).toContain('tool:golden-gate')
    const file = toolDocumentFileOfKind('golden-gate')!
    expect(file.ext).toBe('seqgoldengate')
  })

  it('names its file type and offers its default file name in the new words', () => {
    const file = toolDocumentFileOfKind('golden-gate')!
    expect(file.dialogLabel).toBe('SeqEditor Modular cloning')
    expect(file.description).toBe('SeqEditor Modular cloning')
    expect(file.suggestedName('Modular cloning', null)).toBe('Modular cloning.seqgoldengate')
    expect(file.suggestedName('Modular cloning', 'Level 1')).toBe('Level 1.seqgoldengate')
    expect(TOOL_DOCUMENT_FILES.map((f) => f.kind)).toContain('golden-gate')
  })

  it('names the file type in the new words in the dialogs of the operating system too', () => {
    const main = readFileSync(join(__dirname, '../../../electron/main.cjs'), 'utf8')
    expect(main).toContain("seqgoldengate: 'SeqEditor Modular cloning'")
    expect(main).not.toContain('SeqEditor Golden Gate assembly')
  })

  it('is still found by the names it was known by and by the systems it holds', () => {
    for (const word of ['golden gate', 'greengate', 'greenbraid', 'modular cloning', 'moclo']) expect(goldenGateTool.keywords, word).toContain(word)
  })

  it('still offers the common syntax of Golden Gate as one of its systems, under that name', () => {
    expect(GOLDEN_GATE_SYSTEM.name).toBe('Golden Gate (common syntax)')
  })
})
