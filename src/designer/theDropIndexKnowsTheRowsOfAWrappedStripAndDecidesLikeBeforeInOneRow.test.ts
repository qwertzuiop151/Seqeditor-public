// Reordering blocks by dragging in a strip that is wrapped into rows (07.12.2026): the insertion index is found in the pointer's row; with one row it is the same answer as before.
import { describe, expect, it } from 'vitest'
import { dropIndexForRects, dropIndexForRows } from './designModel'

const block = (left: number, width: number, top: number) => ({ left, right: left + width, top, bottom: top + 64 })
// two rows: blocks 0..2 in the first, 3..4 in the second
const rows = [block(24, 100, 0), block(150, 100, 0), block(276, 100, 0), block(24, 160, 76), block(210, 100, 76)]

describe('dropIndexForRows', () => {
  it('answers in the row the pointer is in, by the middle of each block', () => {
    expect(dropIndexForRows(rows, 100, 30)).toBe(1) // in row one, left of the middle of block 1 (200)
    expect(dropIndexForRows(rows, 100, 100)).toBe(3) // in row two, left of the middle of block 3 (104)... x=100 < 104
    expect(dropIndexForRows(rows, 130, 100)).toBe(4) // right of the middle of block 3, left of the middle of block 4 (260)
  })
  it('takes the end of a row as the gap after its last block', () => {
    expect(dropIndexForRows(rows, 900, 30)).toBe(3) // after block 2, the end of row one
    expect(dropIndexForRows(rows, 900, 100)).toBe(5) // after block 4, the end of row two
  })
  it('takes the nearest row where the pointer is between two or outside', () => {
    expect(dropIndexForRows(rows, 100, 71)).toBe(3) // 71 is nearer to row two (top 76) than to row one (bottom 64)
    expect(dropIndexForRows(rows, 100, -40)).toBe(1) // above row one
    expect(dropIndexForRows(rows, 100, 400)).toBe(3) // below row two
  })
  it('answers as dropIndexForRects does with one row, whatever y is', () => {
    const one = [block(24, 100, 0), block(150, 100, 0), block(276, 100, 0)]
    for (const x of [0, 80, 130, 190, 240, 330, 500]) {
      expect(dropIndexForRows(one, x, 30)).toBe(dropIndexForRects(one, x))
      expect(dropIndexForRows(one, x, 9999)).toBe(dropIndexForRects(one, x))
    }
  })
  it('is 0 with no blocks', () => {
    expect(dropIndexForRows([], 10, 10)).toBe(0)
  })
})
