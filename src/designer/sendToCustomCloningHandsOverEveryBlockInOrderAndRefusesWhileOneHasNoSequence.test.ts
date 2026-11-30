// Issue #219 (29.11.2026): "Send to Custom cloning" makes the blocks of a design the parts of Custom cloning, in design order, the strand of a block being the strand of
// its part. A block without a sequence refuses the WHOLE hand-over, and the message names the blocks that miss one; the list of Custom cloning is not touched then.
// The expected stretches are worked out by hand from the template written here: ACGGATCTTA, the part GGATCT from its base 3 on (0-based 2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPEN_CUSTOM_CLONING_EVENT, addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache } from '../tools/cloning/assemblyParts'
import { rc } from '../tools/cloning/cloningTestSequences'
import { memoryStorage } from '../enzymes/localStorageMock'
import { assemblyPartsOfDesign, blocksWithoutSequence, handoverBlocker, handoverRefusal, sendDesignToAssembly } from './designToAssembly'
import { blockPartOf } from './blockPart'
import { fillBox, makeBox } from './designModel'
import type { Design } from './designTypes'

const TEMPLATE = 'ACGGATCTTA'
const PART = 'GGATCT'
const other = 'CCCAAATTTGGG'

function filled(): Design {
  let d: Design = {
    designVersion: 1,
    title: 'plan',
    boxes: [makeBox({ id: 'a', name: 'Promoter' }), makeBox({ id: 'b', name: 'CDS', direction: 'reverse' }), makeBox({ id: 'c', name: 'Terminator', direction: 'forward' })],
  }
  d = fillBox(d, 'a', blockPartOf({ name: 'x', sequence: other, source: 'pA: 1-12' }))
  d = fillBox(d, 'b', blockPartOf({ name: 'x', sequence: PART, source: 'pB: 3-8', template: { sequence: TEMPLATE, circular: false, start: 2 }, annotations: [{ name: 'g', type: 'CDS', start: 0, end: 2, strand: 1, qualifiers: {} }] }, 'GOI'))
  d = fillBox(d, 'c', blockPartOf({ name: 'x', sequence: 'TTTT', source: 'pC: 1-4' }))
  return d
}

describe('the parts a design hands over', () => {
  it('are its blocks in design order, under the names of the blocks', () => {
    expect(assemblyPartsOfDesign(filled()).map((p) => p.name)).toEqual(['Promoter', 'CDS', 'Terminator'])
    expect(assemblyPartsOfDesign(filled()).map((p) => p.source)).toEqual(['pA: 1-12', 'pB: 3-8', 'pC: 1-4'])
  })

  it('a block with the orientation reverse hands over the reverse strand, with its template and annotations turned with it; the others hand over the part as it is', () => {
    const [fwd, rev, plain] = assemblyPartsOfDesign(filled())
    expect(fwd.sequence).toBe(other)
    expect(fwd.reversed).toBeUndefined()
    expect(plain.sequence).toBe('TTTT')
    // GGATCT reversed and complemented is AGATCC (worked out by hand: reverse TCTAGG, complement AGATCC)
    expect(rev.sequence).toBe('AGATCC')
    expect(rev.sequence).toBe(rc(PART))
    expect(rev.reversed).toBe(true)
    // the template turns with it: ACGGATCTTA becomes TAAGATCCGT, and the part starts where its last base stood on the reverse strand: 10 - 2 - 6 = 2
    expect(rev.template).toMatchObject({ sequence: 'TAAGATCCGT', circular: false, start: 2 })
    expect(rev.template!.sequence.slice(2, 8)).toBe(rev.sequence)
    // the annotation 0-2 of the 6 bp part is 3-5 on the reverse strand, on the minus strand
    expect(rev.annotations).toMatchObject([{ name: 'g', start: 3, end: 5, strand: -1 }])
  })
})

describe('a block without a sequence refuses the hand-over', () => {
  const unfilled = (): Design => {
    const d = filled()
    return { ...d, boxes: d.boxes.map((b) => (b.id === 'b' ? { ...b, part: undefined } : b)).concat(makeBox({ id: 'z', name: '  ' })) }
  }

  it('names every block that misses a sequence, in design order, an empty name as the default of its place', () => {
    expect(blocksWithoutSequence(unfilled())).toEqual(['CDS', 'Block 4'])
    expect(handoverBlocker(unfilled())).toBe('These blocks hold no sequence: CDS, Block 4.')
    expect(handoverRefusal(unfilled())).toBe('Nothing was sent. These blocks hold no sequence: CDS, Block 4.')
  })

  it('no block at all is no design to send', () => {
    expect(handoverBlocker({ designVersion: 1, title: 'x', boxes: [] })).toBe('The design contains no blocks.')
  })

  it('hands over nothing, not the blocks that are filled', () => {
    expect(assemblyPartsOfDesign(unfilled())).toEqual([])
    expect(handoverRefusal(filled())).toBeNull()
  })
})

describe('sending', () => {
  const store = new Map<string, string>()
  let sent: string[]
  let toasts: string[]
  beforeEach(() => {
    store.clear()
    sent = []
    toasts = []
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => void sent.push(e.type), addEventListener: () => undefined, removeEventListener: () => undefined, toastr: { success: (m: string) => void toasts.push(m), warning: () => undefined } })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('replaces the list of Custom cloning by the blocks, in one write, and asks for that window', () => {
    addAssemblyPart({ name: 'old', sequence: 'ACGTACGTAC', source: 'earlier' })
    expect(sendDesignToAssembly(filled())).toBe(3)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['Promoter', 'CDS', 'Terminator'])
    expect(getAssemblyParts()[1]).toMatchObject({ sequence: 'AGATCC', reversed: true })
    expect(getAssemblyParts()[0].reversed).toBeUndefined()
    expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
    expect(toasts[0]).toBe('3 blocks of "plan" sent to Custom cloning as its parts.')
  })

  it('two blocks with one name are two parts, as the list names them', () => {
    const d = filled()
    d.boxes[2] = { ...d.boxes[2], name: 'Promoter' }
    sendDesignToAssembly(d)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['Promoter', 'CDS', 'Promoter (2)'])
  })

  it('a refused design leaves the list, and the window, as they were', () => {
    addAssemblyPart({ name: 'old', sequence: 'ACGTACGTAC', source: 'earlier' })
    const d = filled()
    d.boxes[0] = { ...d.boxes[0], part: undefined }
    sent.length = 0 // what adding the old part said is not the question
    expect(sendDesignToAssembly(d)).toBe(0)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['old'])
    expect(sent).toEqual([])
  })
})
