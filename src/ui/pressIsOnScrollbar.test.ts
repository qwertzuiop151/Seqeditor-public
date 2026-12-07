// A press on a scrollbar is not a click on the background (the Designer deselected its block and the strip of blocks grew away from the pointer).
import { describe, expect, it } from 'vitest'
import { pressIsOnScrollbar } from './pressIsOnScrollbar'

const el = { clientWidth: 1585, clientHeight: 112 } // a strip with a vertical scrollbar of 15 px at its right and a horizontal one of 15 px at its bottom
const press = (offsetX: number, offsetY: number, onItself = true) => {
  const strip = {}
  return { target: onItself ? strip : {}, currentTarget: strip, nativeEvent: { offsetX, offsetY } }
}

describe('pressIsOnScrollbar', () => {
  it('is true on the horizontal scrollbar, under the content area', () => {
    expect(pressIsOnScrollbar(press(400, 118), el)).toBe(true)
    expect(pressIsOnScrollbar(press(400, 112), el)).toBe(true)
  })
  it('is true on the vertical scrollbar, right of the content area', () => {
    expect(pressIsOnScrollbar(press(1590, 40), el)).toBe(true)
  })
  it('is false on the empty background inside the content area', () => {
    expect(pressIsOnScrollbar(press(400, 60), el)).toBe(false)
    expect(pressIsOnScrollbar(press(1584, 111), el)).toBe(false)
  })
  it('is false for a press that landed on something inside the element, wherever its offsets point', () => {
    expect(pressIsOnScrollbar(press(400, 118, false), el)).toBe(false)
  })
})
