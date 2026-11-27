// What the Codon optimization tool hands its window (review finding cs2-02): the coding-strand codons of the CDS annotation the selection lies in, with the frame they were read through.
// The editor's annotations come from getSeqData (the OVE store, which the node run cannot load): a stand-in answers with the feature object the test sets.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { revComp } from '../../util/dna'
import { codonTool } from './codonTool'
import type { CodonPayload } from './CodonView'
import type { ToolContext } from '../toolTypes'

const editor = vi.hoisted(() => ({ features: undefined as Record<string, unknown> | undefined }))
vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({ features: editor.features }) }))

const cds = 'ATGGCTAAACCCGGGTTTAAGGATGAACTGTAA' // 11 codons: M A K P G F K D E L *
const flank = 'CCGGTTAACC'
const START = flank.length
const END = START + cds.length - 1
const ctx = (sequence: string, selection: ToolContext['selection']): ToolContext => ({ editorName: 'doc-1', sequence, circular: false, selection, docTitle: 'pX', openSequences: [] })
const run = async (c: ToolContext) => (await codonTool.run(c))?.payload as CodonPayload | undefined

const warnings: string[] = []
beforeEach(() => {
  warnings.length = 0
  editor.features = undefined
  vi.stubGlobal('window', { toastr: { warning: (msg: string, title: string) => warnings.push(`${title}: ${msg}`) } })
})

describe('the payload of a selection that lies in a CDS annotation', () => {
  it('on the plus strand: the codons of the CDS, and the frame they were read through', async () => {
    editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: 1 } }
    const payload = await run(ctx(flank + cds + flank, { start: START, end: END }))
    expect(payload!.inputSequence).toBe(cds)
    expect(payload!.coding!.frame.forward).toBe(true)
    expect(payload!.coding!.from).toBe(0)
  })

  it('on the minus strand: the reverse complement of the selected bases, which is what the ribosome reads', async () => {
    editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: -1 } }
    const payload = await run(ctx(flank + revComp(cds) + flank, { start: START, end: END }))
    expect(payload!.inputSequence).toBe(cds)
    expect(payload!.coding!.frame.forward).toBe(false)
  })

  it('a selection that begins one base inside: the first codon is not read, so no frame shifted by one base reaches the optimizer', async () => {
    editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: 1 } }
    const payload = await run(ctx(flank + cds + flank, { start: START + 1, end: END }))
    expect(payload!.inputSequence).toBe(cds.slice(3))
  })

  it('a selection with no whole codon of the CDS is refused, and the message names the condition that was checked', async () => {
    editor.features = { f1: { id: 'f1', name: 'bla', type: 'CDS', start: START, end: END, strand: 1 } }
    expect(await codonTool.run(ctx(flank + cds + flank, { start: START + 1, end: START + 4 }))).toBeNull()
    expect(warnings).toEqual(['Codon optimization: The selection covers no whole codon of the CDS bla.'])
  })
})

describe('the payload of a selection without a CDS annotation', () => {
  it('is the selection itself, read as it always was (plus strand, frame 0), with no frame', async () => {
    editor.features = { g: { id: 'g', name: 'x', type: 'gene', start: START, end: END, strand: -1 } } // a gene annotation alone gives no frame
    const payload = await run(ctx(flank + cds + flank, { start: START, end: END }))
    expect(payload!.inputSequence).toBe(cds)
    expect(payload!.coding).toBeUndefined()
  })

  it('and with no selection the whole sequence, as before', async () => {
    editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: 0, end: cds.length - 1, strand: -1 } }
    const payload = await run(ctx(cds, null))
    expect(payload!.inputSequence).toBe(cds)
    expect(payload!.coding).toBeUndefined()
  })
})
