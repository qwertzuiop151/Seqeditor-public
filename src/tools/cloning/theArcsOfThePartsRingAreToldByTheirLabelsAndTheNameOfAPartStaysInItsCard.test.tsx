// The arcs of the ring of the parts say "PCR 1", "PCR 2" ... (or "Part n" where no PCR makes the part) and nothing else; the name a part was given (the feature it was cut from, or the source construct with the
// range of bases) is the hover title of the arc and stands in the card under the ring, where it is renamed (the user's wish of 10.12.2026: "auf den Teilen nur PCR 1, 2, 3 ... und wenn man draufklickt, sieht man
// unten den echten Namen").
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PartsRing from './PartsRing'
import { partsRingOf } from './partsRingModel'

// four arcs of about the same size: a very short arc has no room for text (the ring leaves it blank and the card holds the label)
const parts = [
  { id: 'a', name: 'pUC19 1-2686', bp: 1000, reversed: false },
  { id: 'b', name: 'GFP', bp: 900, reversed: true },
  { id: 'c', name: 'Linker oligos', bp: 800, reversed: false, madeBy: 'annealed' },
  { id: 'd', name: 'mCherry', bp: 700, reversed: false },
]

const drawing = (carried: ReadonlySet<string> = new Set()) =>
  renderToStaticMarkup(
    createElement(PartsRing, {
      model: partsRingOf(parts, () => undefined, carried),
      size: 300,
      selectedKey: null,
      hoverKey: null,
      onHover: () => undefined,
      onSelect: () => undefined,
      onMoveTo: () => undefined,
      onMoveBy: () => undefined,
      onDelete: () => undefined,
    }),
  )

/** The text that runs along the arcs: what is inside the `textPath` elements. */
const arcTexts = (markup: string) => [...markup.matchAll(/<textPath[^>]*>([^<]*)<\/textPath>/g)].map((m) => m[1])

describe('the ring of the parts', () => {
  it('tells every arc by its label: PCR n where a PCR makes the part, Part n where annealed oligos or a primer of the neighbour do', () => {
    expect(arcTexts(drawing())).toEqual(['PCR 1', 'PCR 2', 'Part 3', 'PCR 4'])
    expect(arcTexts(drawing(new Set(['b'])))).toEqual(['PCR 1', 'Part 2', 'Part 3', 'PCR 4'])
  })

  it('writes no name on the arcs; the name is the hover title of the arc and part of its accessible name', () => {
    const markup = drawing()
    for (const text of arcTexts(markup)) for (const p of parts) expect(text).not.toContain(p.name)
    for (const p of parts) {
      expect(markup).toContain(`<title>${p.name}</title>`)
      expect(markup).toContain(`: ${p.name}, `)
    }
  })

  it('carries the label in the model, so the drag tooltip and the card say the same word as the arc', () => {
    expect(partsRingOf(parts, () => undefined, new Set()).arcs.map((a) => a.label)).toEqual(['PCR 1', 'PCR 2', 'Part 3', 'PCR 4'])
  })
})

describe('the label of a short arc', () => {
  const his = [2503, 1000, 911, 1004, 4713].map((bp, i) => ({ id: `p${i}`, name: `a long name of the part ${i + 1}, taken from a file 1-${bp}`, bp, reversed: i === 2 }))
  const ringOf = (size: number) =>
    renderToStaticMarkup(
      createElement(PartsRing, {
        model: partsRingOf(his, () => undefined, new Set()),
        size,
        selectedKey: null,
        hoverKey: null,
        onHover: () => undefined,
        onSelect: () => undefined,
        onMoveTo: () => undefined,
        onMoveBy: () => undefined,
        onDelete: () => undefined,
      }),
    )

  it('is never cut, and every arc of the ring is told the same way: all by PCR n, or all by their numbers', () => {
    for (const size of [260, 300, 340, 380, 440]) {
      const texts = arcTexts(ringOf(size))
      expect(texts.length).toBe(5)
      texts.forEach((t, i) => expect(t).toMatch(new RegExp(`^(PCR )?${i + 1}$`)))
      expect(new Set(texts.map((t) => t.startsWith('PCR'))).size).toBe(1)
    }
  })

  it('writes PCR 1 ... PCR 5 on the arcs at the width the window gives the ring on his screen (the largest size)', () => {
    expect(arcTexts(ringOf(440))).toEqual(['PCR 1', 'PCR 2', 'PCR 3', 'PCR 4', 'PCR 5'])
  })

  it('has an arc for every part at the least size of the ring and tells it, however it is told', () => {
    expect(arcTexts(ringOf(260)).length).toBe(5)
  })
})
