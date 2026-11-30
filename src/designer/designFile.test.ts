import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  designToJson,
  jsonToDesign,
  designToSkeletonSequence,
  designToGenbankSkeleton,
  filenameForDesign,
  saveDesignAsOutcome,
  saveDesignOutcome,
  saveDesignWindow,
  N_PER_UNIT,
} from './designFile'
import { colorForIndex, insertBox, makeBox, removeBox, renameBox } from './designModel'
import type { Design } from './designTypes'

function demo(): Design {
  return {
    designVersion: 1,
    title: 'GreenGate cassette',
    boxes: [
      makeBox({ id: 'b1', name: 'Promoter', length: 120, type: 'promoter', direction: 'forward', color: '#7FB2E5' }),
      makeBox({ id: 'b2', name: 'CDS', length: 300, type: 'CDS', direction: 'reverse', note: 'the payload' }),
    ],
  }
}

describe('.seqdesign round-trip', () => {
  // The ids are keys of the session and are NOT taken from the file (see the next test); everything
  // else survives the round trip unchanged.
  // Revised 29.11.2026 (Designer review B3): a block stored WITHOUT a colour comes back with the colour it was shown in, the palette
  // colour of its position, as its own; a stored colour comes back as it was.
  it('survives designToJson → jsonToDesign unchanged, apart from the block ids and the colour of a block saved without one', () => {
    const d = demo()
    const back = jsonToDesign(designToJson(d))
    const withoutIds = (x: Design) => ({ ...x, boxes: x.boxes.map(({ id: _id, ...rest }) => rest) })
    const expected = withoutIds(d)
    expected.boxes[1] = { ...expected.boxes[1], color: colorForIndex(1) }
    expect(withoutIds(back)).toEqual(expected)
    expect(back.boxes[0].color).toBe('#7FB2E5')
  })

  // Whole-app review 22.11.2026: a file from an earlier session holds box-1, box-2, box-3; ids were
  // kept on load while new ids counted from box-1 again, so the first block added to the loaded
  // design shared its id with a stored one and rename / delete hit both.
  it('gives every loaded block an id that no later block of the session can repeat', () => {
    const stored = JSON.stringify({ designVersion: 1, title: 'x', boxes: ['box-1', 'box-2', 'box-3', 'box-1'].map((id, i) => ({ id, name: `B${i + 1}`, length: 120 })) })
    const loaded = jsonToDesign(stored)
    expect(new Set(loaded.boxes.map((b) => b.id)).size).toBe(4) // even ids that repeat IN the file come out distinct
    const grown = insertBox(loaded, 1)
    expect(new Set(grown.boxes.map((b) => b.id)).size).toBe(5)
    const added = grown.boxes[1]
    expect(renameBox(grown, added.id, 'GFP').boxes.filter((b) => b.name === 'GFP')).toHaveLength(1)
    expect(removeBox(grown, added.id).boxes.map((b) => b.name)).toEqual(['B1', 'B2', 'B3', 'B4'])
  })

  it('writes designVersion and pretty JSON', () => {
    const json = designToJson(demo())
    expect(JSON.parse(json).designVersion).toBe(1)
    expect(json).toContain('\n') // pretty-printed
  })
})

describe('jsonToDesign validation', () => {
  it('rejects invalid JSON', () => {
    expect(() => jsonToDesign('{not json')).toThrow(/JSON/i)
  })
  it('rejects a wrong / missing version', () => {
    expect(() => jsonToDesign(JSON.stringify({ designVersion: 2, boxes: [] }))).toThrow(/version/i)
    expect(() => jsonToDesign(JSON.stringify({ boxes: [] }))).toThrow(/version/i)
  })
  it('rejects a missing boxes array', () => {
    expect(() => jsonToDesign(JSON.stringify({ designVersion: 1 }))).toThrow(/no blocks/i)
  })
  it('coerces missing box fields and generates ids', () => {
    const d = jsonToDesign(JSON.stringify({ designVersion: 1, boxes: [{ name: 'x' }, {}] }))
    expect(d.boxes).toHaveLength(2)
    expect(d.boxes[0].id).toMatch(/^box-\d+$/)
    expect(d.boxes[0].length).toBeGreaterThan(0)
    expect(d.boxes[1].name).toBe('Block 2') // revised 29.11.2026 (Designer review, finding 9): was 'Box 2'
  })
  it('drops an invalid direction', () => {
    const d = jsonToDesign(JSON.stringify({ designVersion: 1, boxes: [{ id: 'a', name: 'a', length: 50, direction: 'sideways' }] }))
    expect(d.boxes[0].direction).toBeUndefined()
  })
})

describe('designToSkeletonSequence', () => {
  it('emits one contiguous feature per box over an N-filled sequence', () => {
    const sk = designToSkeletonSequence(demo())
    expect(sk.features).toHaveLength(2)
    expect(/^N+$/.test(sk.sequence)).toBe(true)
    // contiguous, in order
    expect(sk.features[0].start).toBe(0)
    expect(sk.features[0].end).toBe(120 * N_PER_UNIT - 1)
    expect(sk.features[1].start).toBe(120 * N_PER_UNIT)
    expect(sk.features[1].end).toBe(120 * N_PER_UNIT + 300 * N_PER_UNIT - 1)
    expect(sk.sequence.length).toBe((120 + 300) * N_PER_UNIT)
  })

  it('conserves relative length — double the width, double the N-block', () => {
    const one: Design = { designVersion: 1, title: 't', boxes: [makeBox({ id: 'a', length: 100 }), makeBox({ id: 'b', length: 200 })] }
    const sk = designToSkeletonSequence(one)
    const spanA = sk.features[0].end - sk.features[0].start + 1
    const spanB = sk.features[1].end - sk.features[1].start + 1
    expect(spanB).toBe(spanA * 2)
  })

  it('maps direction → strand and type/name/colour/notes', () => {
    const sk = designToSkeletonSequence(demo())
    expect(sk.features[0].strand).toBe(1)
    expect(sk.features[1].strand).toBe(-1)
    expect(sk.features[0].type).toBe('promoter')
    expect(sk.features[1].name).toBe('CDS')
    expect(sk.features[0].color).toBe('#7FB2E5')
    expect(sk.features[1].notes.note).toEqual(['the payload'])
  })

  it('falls back to misc_feature and a palette colour when unset', () => {
    const sk = designToSkeletonSequence({ designVersion: 1, title: 't', boxes: [makeBox({ id: 'a', name: 'x', length: 40 })] })
    expect(sk.features[0].type).toBe('misc_feature')
    expect(sk.features[0].color).toMatch(/^#/)
  })
})

describe('designToGenbankSkeleton', () => {
  it('produces a GenBank string with an N sequence the editor can open', () => {
    const gb = designToGenbankSkeleton(demo())
    expect(typeof gb).toBe('string')
    expect(gb).toContain('LOCUS')
    expect(gb).toContain('ORIGIN')
    expect(gb.toLowerCase()).toContain('n') // the N-run bases
  })
})

describe('filenameForDesign', () => {
  it('uses the title and given extension', () => {
    expect(filenameForDesign(demo(), '.seqdesign')).toBe('GreenGate cassette.seqdesign')
    expect(filenameForDesign(demo(), 'gb')).toBe('GreenGate cassette.gb')
  })
  it('falls back when the title is blank', () => {
    expect(filenameForDesign({ designVersion: 1, title: '  ', boxes: [] }, 'seqdesign')).toBe('Untitled_design.seqdesign')
  })
})

// Whole-app review 22.11.2026: the design window's Save and Save As returned no value, and the
// workspace took that for "saved". Cancelling the file dialog after choosing Save in the
// unsaved-changes prompt therefore closed the window with the edits lost.
describe('design save: whether a file was written', () => {
  const design: Design = { designVersion: 1, title: 'PlanA', boxes: [makeBox({ name: 'Promoter' })] }
  const native = (answer: string | null, writeFile = vi.fn(async (_p: string, _t: string) => true)) => {
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn(), warning: vi.fn() }, seqEditorNative: { saveDialog: vi.fn(async () => answer), writeFile } })
    return writeFile
  }
  afterEach(() => vi.unstubAllGlobals())

  it('Save As: a cancelled dialog is not a save', async () => {
    const writeFile = native(null)
    expect(await saveDesignAsOutcome(design)).toEqual({ written: false, handle: null, baseName: null })
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('Save As: a failed write is not a save', async () => {
    native(
      'F:/lab/PlanB.seqdesign',
      vi.fn(async () => {
        throw new Error('disk full')
      }),
    )
    expect((await saveDesignAsOutcome(design)).written).toBe(false)
  })

  it('Save As: a written file reports its target and name', async () => {
    const writeFile = native('F:/lab/PlanB.seqdesign')
    expect(await saveDesignAsOutcome(design)).toEqual({ written: true, handle: { nativePath: 'F:/lab/PlanB.seqdesign' }, baseName: 'PlanB' })
    expect(writeFile).toHaveBeenCalledTimes(1)
  })

  it('Save As under a new name: the FILE carries the new name as its title (whole-app review 22.11.2026)', async () => {
    const writeFile = native('F:\\lab\\PlanB.seqdesign')
    await saveDesignAsOutcome(design)
    const written = jsonToDesign(writeFile.mock.calls[0][1])
    expect(written.title).toBe('PlanB') // was 'PlanA': the file reopened under the old name
    expect(written.boxes.map((b) => b.name)).toEqual(['Promoter'])
    expect(design.title).toBe('PlanA') // the design in the window is renamed by its editor, not here
  })

  it('plain Save: writes to the remembered target without asking', async () => {
    const writeFile = native(null)
    const target = { nativePath: 'F:/lab/PlanA.seqdesign' }
    expect(await saveDesignOutcome(design, target)).toEqual({ written: true, handle: target, baseName: null })
    expect(writeFile).toHaveBeenCalledWith('F:/lab/PlanA.seqdesign', expect.stringContaining('"PlanA"'))
  })

  it('plain Save with no remembered target asks, and a cancelled dialog is not a save', async () => {
    native(null)
    expect((await saveDesignOutcome(design, null)).written).toBe(false)
  })

  it('the workspace hands on what the window reports, and never reports a save on its own', async () => {
    const api = { save: vi.fn(async () => false), saveAs: vi.fn(async () => true) }
    expect(await saveDesignWindow(api, design, false)).toBe(false)
    expect(await saveDesignWindow(api, design, true)).toBe(true)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(api.saveAs).toHaveBeenCalledTimes(1)
    native(null)
    expect(await saveDesignWindow(undefined, design, true)).toBe(false) // no window API, dialog cancelled
    expect(await saveDesignWindow(undefined, undefined, true)).toBe(false) // nothing to save
  })
})
