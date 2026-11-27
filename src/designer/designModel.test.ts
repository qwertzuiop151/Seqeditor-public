import { describe, it, expect } from 'vitest'
import {
  createEmptyDesign,
  makeBox,
  insertBox,
  removeBox,
  resizeBox,
  renameBox,
  updateBox,
  reorderBox,
  colorForIndex,
  clampLength,
  widthForLength,
  resizeLengthByPixels,
  dropIndexForX,
  dropIndexForRects,
  insertionToReorderIndex,
  setTitle,
  newBoxId,
  MIN_BOX_LENGTH,
  DEFAULT_BOX_LENGTH,
  PALETTE,
  DESIGN_TYPE_OPTIONS,
  designTypeOptions,
} from './designModel'
import type { Design } from './designTypes'

// A small deterministic design with known ids for order-sensitive assertions.
function demo(): Design {
  return {
    designVersion: 1,
    title: 'demo',
    boxes: [
      makeBox({ id: 'a', name: 'A', length: 100 }),
      makeBox({ id: 'b', name: 'B', length: 200 }),
      makeBox({ id: 'c', name: 'C', length: 300 }),
    ],
  }
}
const ids = (d: Design) => d.boxes.map((b) => b.id)

describe('designTypeOptions (FB-19)', () => {
  it('lists the common types first (frequency order, not alphabetical)', () => {
    expect(DESIGN_TYPE_OPTIONS.slice(0, 3)).toEqual(['CDS', 'promoter', 'terminator'])
    // not alphabetical: CDS would not precede a "5'UTR" if sorted
    const sorted = [...DESIGN_TYPE_OPTIONS].sort()
    expect([...DESIGN_TYPE_OPTIONS]).not.toEqual(sorted)
  })
  it('returns the standard list unchanged for a known/undefined type', () => {
    expect(designTypeOptions(undefined)).toEqual([...DESIGN_TYPE_OPTIONS])
    expect(designTypeOptions('CDS')).toEqual([...DESIGN_TYPE_OPTIONS])
  })
  it('prepends a custom/legacy type so it stays selectable', () => {
    const opts = designTypeOptions('my_custom_type')
    expect(opts[0]).toBe('my_custom_type')
    expect(opts.slice(1)).toEqual([...DESIGN_TYPE_OPTIONS])
    // no duplicate for a value already present
    expect(designTypeOptions('CDS').filter((t) => t === 'CDS')).toHaveLength(1)
  })
})

describe('createEmptyDesign', () => {
  it('starts with exactly one named box and version 1', () => {
    const d = createEmptyDesign()
    expect(d.designVersion).toBe(1)
    expect(d.boxes).toHaveLength(1)
    expect(d.boxes[0].name).toBeTruthy()
    expect(d.boxes[0].length).toBe(DEFAULT_BOX_LENGTH)
  })
  it('honours a supplied title', () => {
    expect(createEmptyDesign('My cassette').title).toBe('My cassette')
  })
})

describe('makeBox / newBoxId', () => {
  it('applies defaults and lets overrides win', () => {
    const b = makeBox({ name: 'Promoter', type: 'promoter', direction: 'forward' })
    expect(b.name).toBe('Promoter')
    expect(b.type).toBe('promoter')
    expect(b.direction).toBe('forward')
    expect(b.length).toBe(DEFAULT_BOX_LENGTH)
    expect(b.id).toMatch(/^box-\d+$/)
  })
  it('generates unique ids', () => {
    expect(newBoxId()).not.toBe(newBoxId())
  })
})

describe('insertBox', () => {
  it('inserts between two boxes at the given index', () => {
    const d = insertBox(demo(), 1, makeBox({ id: 'x' }))
    expect(ids(d)).toEqual(['a', 'x', 'b', 'c'])
  })
  it('inserts at the start and the end', () => {
    expect(ids(insertBox(demo(), 0, makeBox({ id: 'x' })))).toEqual(['x', 'a', 'b', 'c'])
    expect(ids(insertBox(demo(), 3, makeBox({ id: 'x' })))).toEqual(['a', 'b', 'c', 'x'])
  })
  it('clamps an out-of-range index to the ends', () => {
    expect(ids(insertBox(demo(), -5, makeBox({ id: 'x' })))).toEqual(['x', 'a', 'b', 'c'])
    expect(ids(insertBox(demo(), 99, makeBox({ id: 'x' })))).toEqual(['a', 'b', 'c', 'x'])
  })
  it('defaults to a fresh box when none is supplied', () => {
    const d = insertBox(demo(), 1)
    expect(d.boxes).toHaveLength(4)
    expect(d.boxes[1].name).toBeTruthy()
  })
  it('does not mutate the input', () => {
    const d0 = demo()
    insertBox(d0, 1)
    expect(d0.boxes).toHaveLength(3)
  })
})

describe('removeBox', () => {
  it('removes by id', () => {
    expect(ids(removeBox(demo(), 'b'))).toEqual(['a', 'c'])
  })
  it('is a no-op for an unknown id', () => {
    expect(ids(removeBox(demo(), 'zzz'))).toEqual(['a', 'b', 'c'])
  })
  it('can empty the design (last box deletable)', () => {
    let d = demo()
    for (const id of ['a', 'b', 'c']) d = removeBox(d, id)
    expect(d.boxes).toHaveLength(0)
  })
})

describe('resizeBox / clampLength', () => {
  it('sets the length rounded', () => {
    expect(resizeBox(demo(), 'a', 250.6).boxes[0].length).toBe(251)
  })
  it('clamps below the minimum', () => {
    expect(resizeBox(demo(), 'a', 1).boxes[0].length).toBe(MIN_BOX_LENGTH)
    expect(clampLength(-100)).toBe(MIN_BOX_LENGTH)
  })
  it('touches only the targeted box', () => {
    const d = resizeBox(demo(), 'b', 50)
    expect(d.boxes.map((x) => x.length)).toEqual([100, 50, 300])
  })
})

describe('renameBox / updateBox / setTitle', () => {
  it('renames one box', () => {
    expect(renameBox(demo(), 'a', 'Promoter').boxes[0].name).toBe('Promoter')
  })
  it('patches colour/note/type/direction but never the id', () => {
    const d = updateBox(demo(), 'b', { color: '#123456', note: 'hi', type: 'CDS', direction: 'reverse', id: 'HACK' } as never)
    const b = d.boxes[1]
    expect(b.id).toBe('b')
    expect(b.color).toBe('#123456')
    expect(b.note).toBe('hi')
    expect(b.type).toBe('CDS')
    expect(b.direction).toBe('reverse')
  })
  it('updates the design title', () => {
    expect(setTitle(demo(), 'Renamed').title).toBe('Renamed')
  })
})

describe('reorderBox', () => {
  it('moves a box forward', () => {
    expect(ids(reorderBox(demo(), 0, 2))).toEqual(['b', 'c', 'a'])
  })
  it('moves a box backward', () => {
    expect(ids(reorderBox(demo(), 2, 0))).toEqual(['c', 'a', 'b'])
  })
  it('is a no-op for same / out-of-range indices', () => {
    expect(ids(reorderBox(demo(), 1, 1))).toEqual(['a', 'b', 'c'])
    expect(ids(reorderBox(demo(), 5, 0))).toEqual(['a', 'b', 'c'])
  })
  it('clamps the destination into range', () => {
    expect(ids(reorderBox(demo(), 0, 99))).toEqual(['b', 'c', 'a'])
  })
})

describe('geometry helpers', () => {
  it('widthForLength scales by pxPerUnit', () => {
    expect(widthForLength(100, 1.5)).toBe(150)
  })
  it('resizeLengthByPixels converts a pixel delta back into units', () => {
    // start 100 units, drag +60px at 1.5px/unit → +40 units → 140
    expect(resizeLengthByPixels(100, 60, 1.5)).toBe(140)
    // shrink past the floor clamps to MIN
    expect(resizeLengthByPixels(30, -600, 1.5)).toBe(MIN_BOX_LENGTH)
  })
  it('dropIndexForX picks the slot by box midpoints', () => {
    const widths = [100, 100, 100] // midpoints at 50, 150, 250
    expect(dropIndexForX(widths, 10)).toBe(0)
    expect(dropIndexForX(widths, 60)).toBe(1)
    expect(dropIndexForX(widths, 160)).toBe(2)
    expect(dropIndexForX(widths, 999)).toBe(3)
  })
  it('dropIndexForRects: the gap under the pointer, with the insert handles between the blocks (whole-app review 22.11.2026)', () => {
    // the designer's row: each block is followed by a 24 px insert handle
    const row = (n: number, width: number) => Array.from({ length: n }, (_, i) => ({ left: 300 + i * (width + 24), right: 300 + i * (width + 24) + width }))
    const six = row(6, 180)
    // pointer in the gap between block 5 and block 6 (indices 4 and 5): insertion 5, not 6
    const gap = (six[4].right + six[5].left) / 2
    expect(dropIndexForRects(six, gap)).toBe(5)
    expect(dropIndexForX(six.map((r) => r.right - r.left), gap - six[0].left)).toBe(6) // what the widths alone said
    // twelve blocks of minimum width, left edge of block 10 (index 9)
    const twelve = row(12, 30)
    expect(dropIndexForRects(twelve, twelve[9].left + 1)).toBe(9)
    // controls: before everything, behind everything, no blocks
    expect(dropIndexForRects(six, 0)).toBe(0)
    expect(dropIndexForRects(six, 99999)).toBe(6)
    expect(dropIndexForRects([], 10)).toBe(0)
  })
  it('an edit of a block that is no longer there returns the SAME design, so there is nothing to record', () => {
    const d = demo()
    expect(renameBox(d, 'no-such-block', 'GFP')).toBe(d)
    expect(renameBox(d, 'a', 'GFP')).not.toBe(d) // control
  })
  it('insertionToReorderIndex adjusts for the removal off-by-one', () => {
    // dragging index 0 to insertion slot 2 → after removal, destination is 1
    expect(insertionToReorderIndex(0, 2)).toBe(1)
    // dragging index 2 to insertion slot 0 → destination stays 0
    expect(insertionToReorderIndex(2, 0)).toBe(0)
  })
})

describe('colorForIndex', () => {
  it('cycles the palette and handles negatives', () => {
    expect(colorForIndex(0)).toBe(PALETTE[0])
    expect(colorForIndex(PALETTE.length)).toBe(PALETTE[0])
    expect(colorForIndex(-1)).toBe(PALETTE[PALETTE.length - 1])
  })
})
