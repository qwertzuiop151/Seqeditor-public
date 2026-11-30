// Issue #219 (29.11.2026): the sequence of a block is part of the design. It is written to the .seqdesign file with its source, its annotations and the construct it
// came from, read back the same, and filled or removed in single steps of the undo history. A file written before the sequences existed has no sequence in any block.
import { describe, expect, it } from 'vitest'
import { designToJson, jsonToDesign } from './designFile'
import { clearBoxPart, fillBox, isFreshDesign, makeBox, blockTooltip, createEmptyDesign, WAITING_TOOLTIP } from './designModel'
import { blockPartFromJson, blockPartOf, blockPartSignature } from './blockPart'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../util/history'
import type { Design } from './designTypes'

const part = blockPartOf(
  {
    name: 'src',
    sequence: 'acgtacgtacgt',
    source: 'src: 101-112',
    template: { sequence: 'TT' + 'ACGTACGTACGT' + 'GG', circular: true, start: 2 },
    annotations: [{ name: 'a', type: 'CDS', start: 0, end: 5, strand: -1, qualifiers: { gene: ['x'] }, locations: [{ start: 0, end: 1 }, { start: 4, end: 5 }] }],
  },
  'Prrn promoter',
)

function design(): Design {
  return fillBox({ designVersion: 1, title: 't', boxes: [makeBox({ id: 'b1', name: 'Promoter', color: '#7FB2E5' }), makeBox({ id: 'b2', name: 'CDS', color: '#8FCB9B' })] }, 'b1', part)
}

describe('a block that holds a sequence', () => {
  it('keeps its own name, width and colour, writes the bases in capitals, and names where it came from', () => {
    const b = design().boxes[0]
    expect(b).toMatchObject({ name: 'Promoter', length: 120, color: '#7FB2E5' })
    expect(b.part).toMatchObject({ sequence: 'ACGTACGTACGT', source: 'src: 101-112', feature: 'Prrn promoter' })
  })

  it('survives saving to a .seqdesign file and reading it again, template and exons included', () => {
    const back = jsonToDesign(designToJson(design()))
    expect(back.boxes[0].part).toEqual(design().boxes[0].part)
    expect(back.boxes[1].part).toBeUndefined()
  })

  it('a file from before the sequences existed has no sequence in any block', () => {
    const old = JSON.stringify({ designVersion: 1, title: 'x', boxes: [{ id: 'box-1', name: 'A', length: 120 }] })
    expect(jsonToDesign(old).boxes[0].part).toBeUndefined()
  })

  it('a stored sequence that is no run of letters, or an annotation outside it, is not taken over', () => {
    expect(blockPartFromJson({ sequence: '12 34', source: 'x' })).toBeUndefined()
    expect(blockPartFromJson({ sequence: '' })).toBeUndefined()
    const read = blockPartFromJson({ sequence: 'ACGT', source: 'x', annotations: [{ name: 'in', type: 't', start: 0, end: 3, strand: 1, qualifiers: {} }, { name: 'out', type: 't', start: 2, end: 9, strand: 1, qualifiers: {} }] })
    expect(read?.annotations?.map((a) => a.name)).toEqual(['in'])
  })

  it('is one undo step to fill and one to remove, and redo brings each back', () => {
    const empty = fillBox(design(), 'b1', part)
    const base = clearBoxPart(empty, 'b1')
    let h = initHistory(base)
    h = pushHistory(h, fillBox(base, 'b2', part))
    expect(h.present.boxes[1].part).toBeDefined()
    h = undoHistory(h)
    expect(h.present.boxes[1].part).toBeUndefined()
    h = redoHistory(h)
    expect(h.present.boxes[1].part).toEqual(part)
  })

  it('removing the sequence of a block that has none records no edit (the same design comes back)', () => {
    const d = design()
    expect(clearBoxPart(d, 'b2')).toBe(d)
    expect(clearBoxPart(d, 'gone')).toBe(d)
    expect(clearBoxPart(d, 'b1').boxes[0].part).toBeUndefined()
  })

  it('filling a block that is gone changes nothing', () => {
    const d = design()
    expect(fillBox(d, 'gone', part)).toBe(d)
  })

  it('a design whose first block holds a sequence is no longer fresh (Add block gives up the blue)', () => {
    const d = createEmptyDesign()
    expect(isFreshDesign(d)).toBe(true)
    expect(isFreshDesign(fillBox(d, d.boxes[0].id, part))).toBe(false)
  })

  it('the tooltip gives the real length and the source, and a waiting block says it waits; the width stays relative', () => {
    const lines = blockTooltip(design().boxes[0]).split('\n')
    expect(lines).toContain('Sequence: 12 bp from src: 101-112 (Prrn promoter)')
    expect(lines.indexOf('Sequence: 12 bp from src: 101-112 (Prrn promoter)')).toBeLessThan(lines.indexOf('Drag to move; double-click to rename.'))
    expect(blockTooltip(design().boxes[0], true).split('\n')).toContain(WAITING_TOOLTIP)
    expect(blockTooltip(design().boxes[1]).split('\n').some((l) => l.startsWith('Sequence:'))).toBe(false)
  })

  it('the signature the unsaved-changes comparison reads changes with the bases, the source, the template and the annotations, and not with the object', () => {
    const base = blockPartSignature(part)
    expect(blockPartSignature({ ...part })).toBe(base)
    expect(blockPartSignature({ ...part, sequence: 'ACGTACGTACGA' })).not.toBe(base)
    expect(blockPartSignature({ ...part, source: 'src: 102-113' })).not.toBe(base)
    expect(blockPartSignature({ ...part, template: undefined })).not.toBe(base)
    expect(blockPartSignature({ ...part, annotations: [] })).not.toBe(base)
    // a source construct of 300 kb does not make the signature long
    const big = { ...part, template: { sequence: 'A'.repeat(300_000), circular: true, start: 0 } }
    expect(blockPartSignature(big).length).toBeLessThan(2000)
  })
})
