// The ring of the parts is a drag surface: a part is moved along it with pointer events, and a pointer press does not stop the browser from selecting text. Moving a part across the ring
// therefore marked the names along the arcs and the fields of the seams at the same time (reported 08.12.2026: dragging and dropping also marks the text in the drawing). The ring takes no text
// selection; the guard reads the rendered drawing, so a later rewrite of the ring keeps the rule.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import PartsRing from './PartsRing'
import { partsRingOf } from './partsRingModel'

const parts = [
  { id: 'a', name: 'Backbone', bp: 3000, reversed: false },
  { id: 'b', name: 'Promoter', bp: 800, reversed: false },
  { id: 'c', name: 'Reporter', bp: 1500, reversed: true },
]

const drawing = () =>
  renderToStaticMarkup(
    createElement(PartsRing, {
      model: partsRingOf(parts, () => undefined, new Set()),
      size: 320,
      selectedKey: null,
      hoverKey: null,
      onHover: () => undefined,
      onSelect: () => undefined,
      onMoveTo: () => undefined,
      onMoveBy: () => undefined,
      onDelete: () => undefined,
    }),
  )

describe('the ring of the parts', () => {
  it('draws the labels of its parts, so the guard has text to protect', () => {
    const markup = drawing()
    parts.forEach((_, i) => expect(markup).toContain(`PCR ${i + 1}`))
  })

  it('takes no text selection, because a part is dragged along it', () => {
    const svgTag = drawing().match(/<svg[^>]*>/)?.[0] ?? ''
    expect(svgTag).toMatch(/user-select:\s*none/)
  })
})
