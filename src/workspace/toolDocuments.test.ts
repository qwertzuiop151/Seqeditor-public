// The windows of a tool that are documents of their own (workspace/toolDocuments.ts): one registry and one table for an alignment, Custom cloning and Golden Gate, so that the Workspace saves, opens and guards
// the three through the same functions.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { alignSessionSnapshot, serializeAlignSession, type AlignSession } from '../align/alignSession'
import { registerAlignSession } from '../align/alignSessionRegistry'
import { isSequenceFile, isSupportedFile, SUPPORTED_EXTS } from '../io/fileTypes'
import { describeChanges } from './describeChanges'
import { SAVABLE_DOC_KINDS, canBeSaved } from './docKinds'
import { saveShortcutFor } from './saveShortcut'
import type { ListSnapshot } from './toolDocumentListBlock'
import {
  TOOL_DOCUMENT_FILES,
  isToolDocumentKind,
  notifyToolDocumentChanged,
  onToolDocumentRegistered,
  registerToolDocument,
  subscribeToolDocumentChanges,
  toolDocumentFileOfKind,
  toolDocumentFileOfName,
  toolDocumentOf,
  type ToolDocument,
} from './toolDocuments'

const doc = (over: Partial<ToolDocument> = {}): ToolDocument => ({ serialize: () => 'text', snapshot: () => null, emptyReason: () => null, ...over })

describe('the registry of the windows that are documents', () => {
  it('finds a window by its payload, tells the Workspace when one registers (its clean baseline) and forgets it when it is taken out', () => {
    const payload = {}
    const seen: object[] = []
    onToolDocumentRegistered((p) => seen.push(p))
    const stop = registerToolDocument(payload, doc({ serialize: () => 'one' }))
    expect(seen).toEqual([payload])
    expect(toolDocumentOf(payload)?.serialize()).toBe('one')
    stop()
    expect(toolDocumentOf(payload)).toBeNull()
    onToolDocumentRegistered(null)
  })

  it('a window that registered again is not taken out by the first one stopping late', () => {
    const payload = {}
    const first = doc({ serialize: () => 'first' })
    const second = doc({ serialize: () => 'second' })
    const stopFirst = registerToolDocument(payload, first)
    const stopSecond = registerToolDocument(payload, second)
    stopFirst()
    expect(toolDocumentOf(payload)?.serialize()).toBe('second')
    stopSecond()
  })

  it('tells whoever listens that a window changed, until they stop', () => {
    let told = 0
    const stop = subscribeToolDocumentChanges(() => told++)
    notifyToolDocumentChanged()
    notifyToolDocumentChanged()
    stop()
    notifyToolDocumentChanged()
    expect(told).toBe(2)
  })

  it('knows nothing of a payload that is no object, or that no window registered', () => {
    expect(toolDocumentOf(undefined)).toBeNull()
    expect(toolDocumentOf('x')).toBeNull()
    expect(toolDocumentOf({})).toBeNull()
  })

  it('reads an alignment window through the registry that is older than this one: the same five answers, from its session as it is now', () => {
    const payload = {}
    let session: AlignSession = { reference: { docTitle: 't', reference: 'ACGT', referenceName: 'r', referenceFeatures: [], circular: true }, reads: [], selected: [], done: null }
    const stop = registerAlignSession(payload, () => session)
    expect(toolDocumentOf(payload)?.emptyReason()).toBe('The alignment contains no reads.')
    session = { ...session, reads: [{ id: 'r1' } as never] }
    const d = toolDocumentOf(payload)!
    expect(d.emptyReason()).toBeNull()
    expect(d.snapshot()).toEqual(alignSessionSnapshot(session))
    expect(JSON.parse(d.serialize()).reads).toEqual(JSON.parse(serializeAlignSession(session)).reads)
    stop()
  })
})

describe('the table of the kinds', () => {
  it('names a Custom cloning window .seqcloning and a Golden Gate window .seqgoldengate beside the alignment .seqaln, and every kind is a savable kind', () => {
    expect(TOOL_DOCUMENT_FILES.map((f) => [f.kind, f.ext])).toEqual([
      ['align-reads', 'seqaln'],
      ['custom-cloning', 'seqcloning'],
      ['golden-gate', 'seqgoldengate'],
    ])
    for (const f of TOOL_DOCUMENT_FILES) {
      expect(canBeSaved(f.kind), `${f.kind} is not in SAVABLE_DOC_KINDS`).toBe(true)
      expect(SAVABLE_DOC_KINDS as readonly string[]).toContain(f.kind)
      expect(isToolDocumentKind(f.kind)).toBe(true)
    }
    expect(isToolDocumentKind('digest')).toBe(false)
    expect(isToolDocumentKind('sequence')).toBe(false)
    expect(isToolDocumentKind('design')).toBe(false)
  })

  it('the kinds that are documents of their own answer Ctrl+S in the Workspace (a sequence window\'s key belongs to OVE)', () => {
    const ctrlS = { key: 's', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }
    expect(saveShortcutFor(ctrlS, 'custom-cloning')).toBe('save')
    expect(saveShortcutFor(ctrlS, 'golden-gate')).toBe('save')
    expect(saveShortcutFor({ ...ctrlS, key: 'S', shiftKey: true }, 'custom-cloning')).toBe('saveAs')
    expect(saveShortcutFor(ctrlS, 'digest')).toBeNull()
  })

  it('finds the kind a file opens as by its name, and no kind for a construct or a design', () => {
    expect(toolDocumentFileOfName('My design.SEQCLONING')?.kind).toBe('custom-cloning')
    expect(toolDocumentFileOfName('kit.seqgoldengate')?.kind).toBe('golden-gate')
    expect(toolDocumentFileOfName('reads.seqaln')?.kind).toBe('align-reads')
    expect(toolDocumentFileOfName('pDC070.gb')).toBeUndefined()
    expect(toolDocumentFileOfName('plan.seqdesign')).toBeUndefined()
    expect(toolDocumentFileOfName('seqcloning')).toBeUndefined()
  })

  it('the files open, are offered by every dialog, and are never read as a construct (a folder of plasmids with a saved window in it)', () => {
    for (const f of TOOL_DOCUMENT_FILES) {
      expect(SUPPORTED_EXTS).toContain(`.${f.ext}`)
      expect(isSupportedFile(`x.${f.ext}`)).toBe(true)
      expect(isSequenceFile(`x.${f.ext}`), `${f.ext} would be read as a sequence`).toBe(false)
    }
  })

  it('offers the name of the window\'s own wish, else the title, and never a title that is the default of an unsaved window twice', () => {
    const cloning = toolDocumentFileOfKind('custom-cloning')!
    expect(cloning.suggestedName('Custom cloning', 'My design')).toBe('My design.seqcloning')
    expect(cloning.suggestedName('Custom cloning', null)).toBe('Custom cloning.seqcloning')
    expect(cloning.suggestedName('pDC assembly v2', null)).toBe('pDC assembly v2.seqcloning')
    expect(cloning.suggestedName('Custom cloning', 'a/b: c?')).toBe('a_b_ c_.seqcloning')
    const gg = toolDocumentFileOfKind('golden-gate')!
    expect(gg.suggestedName('Golden Gate assembly', null)).toBe('Golden Gate assembly.seqgoldengate')
    expect(gg.suggestedName('Golden Gate assembly', 'Level 1')).toBe('Level 1.seqgoldengate')
    // the alignment keeps the name it always offered: the construct leads, no inner extension
    const align = toolDocumentFileOfKind('align-reads')!
    expect(align.suggestedName('Alignment: pDC070.gbk', null)).toBe('pDC070_alignment.seqaln')
    expect(align.suggestedName('reads of x', null)).toBe('reads of x.seqaln')
  })
})

describe('the change lines of the question on close name what changed', () => {
  const part = (id: string, name: string, sig = 's') => ({ id, name, sig })
  // the list-level block as the guard reads it: per member the line shown when it changes, and its value (a member the Designer branch adds later is one more pair)
  const listOf = (productName: string): ListSnapshot => [['Product name changed', productName]]
  const base = { kind: 'cloning' as const, parts: [part('p1', 'Promoter'), part('p2', 'CDS')], method: 'typeIIS', steps: 'auto', enzymes: 'null', overhangs: '[]', junctionEnzymes: '[]', list: listOf(''), oligoNames: '0' }

  it('Custom cloning: parts added, removed, edited and reordered, and each choice that changed', () => {
    expect(describeChanges(base, base)).toEqual([])
    expect(describeChanges(base, { ...base, parts: [...base.parts, part('p3', 'Terminator')] })).toEqual(['Parts added: Terminator'])
    expect(describeChanges(base, { ...base, parts: [base.parts[0]] })).toEqual(['Parts removed: CDS'])
    expect(describeChanges(base, { ...base, parts: [base.parts[0], part('p2', 'CDS', 'other')] })).toEqual(['Parts edited: CDS'])
    expect(describeChanges(base, { ...base, parts: [...base.parts].reverse() })).toEqual(['Parts reordered'])
    expect(describeChanges(base, { ...base, method: 'gibson', steps: 'single', enzymes: '["BsaI"]', overhangs: '[1]', junctionEnzymes: '[2]', overlapSides: '[3]', list: listOf('x'), oligoNames: '1' })).toEqual([
      'Method changed',
      'Steps changed',
      'Enzymes changed',
      'Overhang choices changed',
      'Enzyme choices changed',
      'Overlap side choices changed',
      'Product name changed',
      'Oligo names changed',
    ])
  })

  it('Custom cloning: the side of a Gibson overlap is a choice of its own, and a snapshot without it reads as no choice', () => {
    expect(describeChanges(base, { ...base, overlapSides: '[["p1|p2","right"]]' })).toEqual(['Overlap side choices changed'])
    expect(describeChanges({ ...base, overlapSides: '[["p1|p2","right"]]' }, base)).toEqual(['Overlap side choices changed'])
    expect(describeChanges(base, { ...base, overlapSides: '[]' })).toEqual([])
  })

  it('Golden Gate: plasmids added, removed, edited and reordered, the system and the product name', () => {
    const gg = { kind: 'golden-gate' as const, parts: [part('a', 'pA'), part('b', 'pB')], system: 'S', list: listOf('') }
    expect(describeChanges(gg, gg)).toEqual([])
    expect(describeChanges(gg, { ...gg, parts: [...gg.parts, part('c', 'pC')] })).toEqual(['Plasmids added: pC'])
    expect(describeChanges(gg, { ...gg, parts: [gg.parts[0]] })).toEqual(['Plasmids removed: pB'])
    expect(describeChanges(gg, { ...gg, parts: [part('a', 'pA', 'new'), gg.parts[1]] })).toEqual(['Plasmids edited: pA'])
    expect(describeChanges(gg, { ...gg, parts: [...gg.parts].reverse() })).toEqual(['Plasmids reordered'])
    expect(describeChanges(gg, { ...gg, system: 'T', list: listOf('x') })).toEqual(['System changed', 'Product name changed'])
  })
})

describe('the Workspace saves, opens and guards the kinds through these functions, one path for all', () => {
  const src = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

  it('one save function for the three kinds, with the dialog of the kind, and no second one for the alignment', () => {
    expect(src).toContain('const saveToolDocument = async (id: string, title: string, kind: string, as: boolean)')
    expect(src).toContain('if (isToolDocumentKind(doc.kind)) return saveToolDocument(id, doc.title, doc.kind, !!opts.as)')
    expect(src).not.toContain('saveAlignmentDoc')
    expect(src).toContain('nb.saveDialog(suggested, [file.ext])')
  })

  it('a plan that is still on its way is waited for before the file is written, and an empty window says why nothing is saved', () => {
    expect(src).toMatch(/const empty = doc\.emptyReason\(\)[\s\S]{0,160}window\.toastr\?\.warning\(empty, 'Nothing to save'\)/)
    expect(src).toMatch(/await doc\.settled\?\.\(\)\s*const text = doc\.serialize\(\)/)
  })

  it('the dirty comparison asks the window for its snapshot, and the windows without an OVE slice are polled by kind', () => {
    expect(src).toContain('const doc = toolDocumentOf(toolPayloads.current[id])\n    if (doc) return doc.snapshot()')
    expect(src).toContain("const isSliceless = (kind: string) => kind === 'design' || isToolDocumentKind(kind)")
  })

  it('opens a saved window of these kinds from a file, a drop and Quick-open, one window per FILE, as a window of its own that replaces nothing and asks nothing (issue #242)', () => {
    expect(src).toContain('const savedWindow = toolDocumentFileOfName(file.name)')
    expect(src).toContain('const openSavedWindowFile = async (file: File, key: string, kind: string)')
    // the list-level values of the file (the name of the list and the setting "Annotate parts") travel with the parts into the list of the NEW window (cloningDocument.listSeedOfPayload), not into a shared list
    const opener = src.slice(src.indexOf('const openSavedWindowFile = async'), src.indexOf('const openDesignFile = async'))
    expect(opener).toContain("const doc = kind === 'custom-cloning' ? parseCloningDocument(text) : parseGoldenGateDocument(text)")
    expect(opener).toContain('openToolWindow(kind, { document: doc }, base)')
    // it replaced the list or a window after a question (title 'Replace parts' / 'Replace window'); several windows can be open at once, so nothing is replaced and nothing is asked
    expect(opener).not.toMatch(/Replace parts|Replace window|forceClose|restoreAssemblyParts|confirm\(/)
    expect(src).toMatch(/const open = Object\.keys\(docOpenKey\.current\)\.find\(\(id\) => docOpenKey\.current\[id\] === key\)\s*if \(open\) \{\s*focus\(open\)[\s\S]{0,180}(?:else void |return )openSavedWindowFile\(file, key, savedWindow\.kind\)/)
  })
})
