// What the Silent mutations tool (silentTool.tsx, the entry of the window) does before the window opens (review finding cst-13: no test imported it, and a tool that never refused, opening the window on
// a selection without a coding annotation, passed every test). The definition of the module is that it works inside a coding region: an amino acid can only be kept inside a CDS or gene, so without
// such an annotation over the selection there is no protein to preserve, and the tool says that and opens nothing. The annotations come from the editor's store (getSeqData), which the node run cannot
// load: a stand-in answers with the feature object the test sets.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { silentMutationsTool } from './silentTool'
import type { SilentPayload } from './SilentMutationsView'
import type { ToolContext } from '../toolTypes'

const editor = vi.hoisted(() => ({ features: undefined as Record<string, unknown> | undefined }))
vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({ features: editor.features }) }))

const warnings: string[] = []
beforeEach(() => {
  warnings.length = 0
  editor.features = undefined
  vi.stubGlobal('window', { toastr: { warning: (msg: string, title: string) => warnings.push(`${title}: ${msg}`) } })
})

const SEQUENCE = 'ccggttaacc' + 'atggctaaaccctaa' + 'ggccttaagg' // 35 bases, lower case as a GenBank file has them: the CDS atg gct aaa ccc taa lies at 10..24
const ctx = (selection: ToolContext['selection'], sequence = SEQUENCE): ToolContext => ({ editorName: 'doc-1', sequence, circular: false, selection, docTitle: 'pX', openSequences: [] })
const cds = (over: Record<string, unknown> = {}) => ({ id: 'c1', name: 'bla', type: 'CDS', start: 10, end: 24, strand: 1, ...over })
const payloadOf = async (c: ToolContext) => (await silentMutationsTool.run(c))?.payload as SilentPayload | undefined

describe('the tool refuses what it has no protein for, and says which condition it checked', () => {
  it('no selection: it asks for a region within a CDS or gene, and opens nothing', async () => {
    editor.features = { c1: cds() }
    expect(await silentMutationsTool.run(ctx(null))).toBeNull()
    expect(warnings).toEqual(['Silent mutations: Select a region within a CDS or gene first.'])
  })

  it('a selection that no CDS or gene annotation overlaps: refused, with the condition that was checked (not "too short" and not "not a coding sequence")', async () => {
    editor.features = { c1: cds({ start: 10, end: 24 }), p1: { id: 'p1', name: 'prom', type: 'promoter', start: 0, end: 9, strand: 1 } }
    // 0..9 holds a promoter, which defines no frame, and the CDS begins at 10
    expect(await silentMutationsTool.run(ctx({ start: 0, end: 9 }))).toBeNull()
    expect(warnings).toEqual(['Silent mutations: The selection does not overlap a CDS or gene annotation.'])
  })

  it('a construct without any annotation: refused the same way', async () => {
    editor.features = {}
    expect(await silentMutationsTool.run(ctx({ start: 10, end: 24 }))).toBeNull()
    expect(warnings).toEqual(['Silent mutations: The selection does not overlap a CDS or gene annotation.'])
  })

  it('a selection that shares one base with the CDS is enough: the tool opens (the selection is the search range, not the frame)', async () => {
    editor.features = { c1: cds() }
    const result = await silentMutationsTool.run(ctx({ start: 24, end: 30 }))
    expect(result).not.toBeNull()
    expect(warnings).toEqual([])
  })
})

describe('what the window is given', () => {
  it('the whole construct in upper case, its length, the selection (the search range), the frame of the annotation, the document and the editor', async () => {
    editor.features = { c1: cds({ start: 10, end: 24, strand: -1 }) }
    const result = await silentMutationsTool.run(ctx({ start: 12, end: 20 }))
    expect(result!.title).toBe('Silent mutations: bla')
    const payload = result!.payload as SilentPayload
    expect(payload.sequence).toBe(SEQUENCE.toUpperCase())
    expect(payload.seqLen).toBe(35)
    expect(payload.selection).toEqual({ start: 12, end: 20 })
    expect(payload.docTitle).toBe('pX')
    expect(payload.editorName).toBe('doc-1')
    expect(payload.frames).toHaveLength(1)
    expect(payload.frames[0]).toMatchObject({ featureName: 'bla', featureType: 'CDS', start: 10, end: 24, forward: false, frameOffset: 0, length: 15 })
  })

  it('the frame comes from the annotation: codon_start 2 gives frame +1', async () => {
    editor.features = { c1: { ...cds(), notes: { codon_start: ['2'] } } }
    const payload = await payloadOf(ctx({ start: 10, end: 24 }))
    expect(payload!.frames[0].frameOffset).toBe(1)
  })

  it('a gene alone is a frame (the window then says GENE), a CDS of the same range comes first and names the window', async () => {
    editor.features = { g1: { id: 'g1', name: 'bla-gene', type: 'gene', start: 10, end: 24, strand: 1 }, c1: cds() }
    const result = await silentMutationsTool.run(ctx({ start: 10, end: 24 }))
    const frames = (result!.payload as SilentPayload).frames
    expect(frames.map((f) => [f.featureType, f.featureName])).toEqual([['CDS', 'bla'], ['GENE', 'bla-gene']])
    expect(result!.title).toBe('Silent mutations: bla')
    editor.features = { g1: { id: 'g1', name: 'bla-gene', type: 'gene', start: 10, end: 24, strand: 1 } }
    const alone = await silentMutationsTool.run(ctx({ start: 10, end: 24 }))
    expect((alone!.payload as SilentPayload).frames.map((f) => f.featureType)).toEqual(['GENE'])
    expect(alone!.title).toBe('Silent mutations: bla-gene')
  })

  it('is offered for a sequence, and says what it acts on', () => {
    expect(silentMutationsTool.id).toBe('silent-mutations')
    expect(silentMutationsTool.resultKind).toBe('silent')
    expect(silentMutationsTool.appliesTo?.('sequence')).toBe(true)
    expect(silentMutationsTool.appliesTo?.('alignment' as never)).toBe(false)
    expect(silentMutationsTool.needs).toEqual({ target: 'a selection within a coding region', gate: 'selection' })
  })
})

describe('the seed of a start from the right-click menu of a cut site (cutSiteQuickPath.ts)', () => {
  it('reaches the window as the enzyme of the site to remove; a start without a seed hands none', async () => {
    editor.features = { c1: cds() }
    const seeded = await payloadOf({ ...ctx({ start: 12, end: 17 }), seed: { enzyme: 'EcoRI' } })
    expect(seeded!.siteSeed).toEqual({ enzyme: 'EcoRI' })
    expect(seeded!.selection).toEqual({ start: 12, end: 17 }) // the pane selected the recognition site: it is the search range
    expect((await payloadOf(ctx({ start: 12, end: 17 })))!.siteSeed).toBeUndefined()
  })

  it('is read only in the shape this tool knows: the seed of another module (a PCR region) is no seed here', async () => {
    editor.features = { c1: cds() }
    expect((await payloadOf({ ...ctx({ start: 12, end: 17 }), seed: { region: { start: 12, end: 17 } } }))!.siteSeed).toBeUndefined()
    expect((await payloadOf({ ...ctx({ start: 12, end: 17 }), seed: { enzyme: '' } }))!.siteSeed).toBeUndefined()
  })

  it('does not lift a refusal: a seed with a selection that no coding annotation overlaps opens nothing', async () => {
    editor.features = { c1: cds() }
    expect(await silentMutationsTool.run({ ...ctx({ start: 0, end: 5 }), seed: { enzyme: 'EcoRI' } })).toBeNull()
    expect(warnings).toEqual(['Silent mutations: The selection does not overlap a CDS or gene annotation.'])
  })
})
