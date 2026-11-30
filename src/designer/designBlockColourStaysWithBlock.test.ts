// Designer review 29.11.2026, B3: a block without a stored colour took the palette colour of its POSITION, so inserting or moving
// a block recoloured the others (Prrn promoter turned from blue to amber to violet). A block now gets its colour when it is created.
import { describe, expect, it } from 'vitest'
import { colorForNewBlock, createEmptyDesign, insertBox, makeBox, reorderBox, PALETTE } from './designModel'
import { designToJson, jsonToDesign } from './designFile'

describe('a block keeps the colour it was created with', () => {
  it('the first block of a new design and every inserted block carry a stored colour', () => {
    let d = createEmptyDesign()
    expect(d.boxes[0].color).toBe(PALETTE[0])
    d = insertBox(d, 1)
    d = insertBox(d, 0)
    expect(d.boxes.every((b) => typeof b.color === 'string' && b.color.length > 0)).toBe(true)
  })
  it('inserting a block at the start and moving blocks never changes the colour of the others', () => {
    let d = createEmptyDesign()
    const first = d.boxes[0]
    d = insertBox(d, 1)
    const second = d.boxes[1]
    d = insertBox(d, 0) // before both
    d = reorderBox(d, 2, 0) // the second block to the front
    const byId = new Map(d.boxes.map((b) => [b.id, b.color]))
    expect(byId.get(first.id)).toBe(first.color)
    expect(byId.get(second.id)).toBe(second.color)
  })
  it('a new block differs from both neighbours and prefers the least used palette colour', () => {
    let d = createEmptyDesign()
    for (let i = 0; i < 6; i++) d = insertBox(d, d.boxes.length)
    d.boxes.forEach((b, i) => {
      if (i > 0) expect(b.color).not.toBe(d.boxes[i - 1].color)
    })
    expect(new Set(d.boxes.map((b) => b.color)).size).toBe(7) // seven blocks, seven palette colours
    const mid = colorForNewBlock(d, 3)
    expect(mid).not.toBe(d.boxes[2].color)
    expect(mid).not.toBe(d.boxes[3].color)
    expect(mid).toBe(PALETTE[7]) // the one colour not yet used
  })
  it('a block that brings its own colour keeps it', () => {
    const d = insertBox(createEmptyDesign(), 0, makeBox({ color: '#123456' }))
    expect(d.boxes[0].color).toBe('#123456')
  })
  it('a design file saved without colours loads with the colours it was shown in, and they stay put after an insert', () => {
    const old = JSON.stringify({ designVersion: 1, title: 'x', boxes: [{ name: 'A', length: 120 }, { name: 'B', length: 120 }, { name: 'C', length: 120 }] })
    const loaded = jsonToDesign(old)
    expect(loaded.boxes.map((b) => b.color)).toEqual([PALETTE[0], PALETTE[1], PALETTE[2]])
    const grown = insertBox(loaded, 0)
    expect(grown.boxes.slice(1).map((b) => b.color)).toEqual([PALETTE[0], PALETTE[1], PALETTE[2]])
    // and saving writes them, so the next load is the same
    expect(jsonToDesign(designToJson(grown)).boxes.map((b) => b.color)).toEqual(grown.boxes.map((b) => b.color))
  })
})
