// The PCR tool (pcrTool.tsx) is what the Workspace starts: from the Tools menu, from the right-click menu of a primer (the primer is the seed: it is the reaction), and from the right-click menu of a range (the range is the
// region). It captures the focused construct and what the launching gesture handed over; the window itself is the frame (PcrWorkbenchView). These decisions were pinned by regexes on the text of the file; here the
// tool is RUN with the contexts the Workspace gives it, and the payload it hands to its window is read. The frame and the store of the editors (OVE) are replaced: neither is what this file reads.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToolContext } from '../toolTypes'
import { pcrTool } from './pcrTool'
import type { PcrPayload } from './PcrWorkbenchView'

vi.mock('./PcrWorkbenchView', () => ({ default: () => null }))
const slices = vi.hoisted(() => ({ asked: [] as string[], slice: undefined as unknown }))
vi.mock('../../ove/selectors', () => ({
  getSlice: (editorName: string) => {
    slices.asked.push(editorName)
    return slices.slice
  },
}))

const SEQUENCE = 'ACGT'.repeat(500) // 2000 bp
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({ editorName: 'doc-3', sequence: SEQUENCE, circular: false, selection: null, docTitle: 'construct.gb', openSequences: [], ...over })
const payloadOf = async (c: ToolContext) => (await pcrTool.run(c))!.payload as PcrPayload

beforeEach(() => {
  slices.asked.length = 0
  slices.slice = undefined
})

describe('what the tool is started for', () => {
  it('runs on a construct and on nothing else, and is the module PCR whose windows are of the kind pcr', () => {
    expect(pcrTool.appliesTo('sequence')).toBe(true)
    for (const kind of ['design', 'digest', 'pcr', 'align-reads']) expect(pcrTool.appliesTo(kind), kind).toBe(false)
    expect([pcrTool.id, pcrTool.label, pcrTool.resultKind]).toEqual(['pcr', 'PCR', 'pcr'])
  })

  it('opens a window titled after the construct and carrying its sequence, name and editor', async () => {
    const result = (await pcrTool.run(ctx()))!
    expect(result.title).toBe('PCR: construct.gb')
    const p = result.payload as PcrPayload
    expect([p.sequence, p.docTitle, p.editorName]).toEqual([SEQUENCE, 'construct.gb', 'doc-3'])
  })

  it('opens no window, and says so, for a construct without bases', async () => {
    const warnings: string[] = []
    vi.stubGlobal('window', { toastr: { warning: (m: string) => void warnings.push(m) } })
    try {
      expect(await pcrTool.run(ctx({ sequence: '' }))).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(warnings).toEqual(['The construct contains no sequence.'])
  })
})

describe('the primer of a right-click menu', () => {
  it('is handed over as the primer that is in the reaction when the window opens', async () => {
    const p = await payloadOf(ctx({ seed: { name: 'oFwd', sequence: 'GATTACAGATTACAGATTAC' } }))
    expect(p.initialPrimers).toEqual([{ name: 'oFwd', sequence: 'GATTACAGATTACAGATTAC' }])
  })

  it('is no primer unless it has a name and a sequence', async () => {
    expect((await payloadOf(ctx())).initialPrimers).toBeUndefined()
    expect((await payloadOf(ctx({ seed: { name: 'oFwd' } }))).initialPrimers).toBeUndefined()
    expect((await payloadOf(ctx({ seed: { name: 5, sequence: 'GATTACAGATTACAGATTAC' } }))).initialPrimers).toBeUndefined()
    expect((await payloadOf(ctx({ seed: { region: { start: 1, end: 50 } } }))).initialPrimers).toBeUndefined()
  })
})

describe('the region of the window', () => {
  it('is the range a right-click menu handed over, also when something else is selected', async () => {
    const p = await payloadOf(ctx({ seed: { region: { start: 100, end: 199 } }, selection: { start: 500, end: 600 } }))
    expect(p.region).toEqual({ start: 100, end: 199 })
  })

  it('is the selection when the menu handed over none, or one that is no range of the construct', async () => {
    expect((await payloadOf(ctx({ selection: { start: 500, end: 600 } }))).region).toEqual({ start: 500, end: 600 })
    expect((await payloadOf(ctx({ seed: { region: { start: 100, end: 2000 } }, selection: { start: 500, end: 600 } }))).region).toEqual({ start: 500, end: 600 })
    expect((await payloadOf(ctx({ seed: { region: { start: -1, end: 5 } }, selection: { start: 500, end: 600 } }))).region).toEqual({ start: 500, end: 600 })
  })

  it('may span the origin, and is none without a range', async () => {
    expect((await payloadOf(ctx({ seed: { region: { start: 1900, end: 50 } } }))).region).toEqual({ start: 1900, end: 50 })
    expect((await payloadOf(ctx())).region).toBeNull()
  })
})

describe('what the window needs from the editor the region was selected in', () => {
  it('is its annotations and what its map hides, read from the editor of the construct', async () => {
    const features = { f1: { id: 'f1', name: 'gene', start: 10, end: 90 } }
    const primers = { p1: { id: 'p1', name: 'oFwd', start: 10, end: 30 } }
    const visibility = { featureTypesToHide: { gene: true } }
    slices.slice = { sequenceData: { features, primers }, annotationVisibility: visibility }
    const p = await payloadOf(ctx())
    expect(slices.asked).toEqual(['doc-3'])
    expect([p.features, p.primers, p.visibility]).toEqual([features, primers, visibility])
  })

  it('is nothing when the editor has no state', async () => {
    const p = await payloadOf(ctx())
    expect([p.features, p.primers, p.visibility]).toEqual([undefined, undefined, undefined])
  })
})
