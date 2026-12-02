// The ring of the slots in the Modular cloning window is the one view of the assembly: the segments answer the pointer and the keyboard, an empty slot shows a plus sign, the box beside a part carries what the table
// of the assembly carried (overhangs, length, position, the switch of the part, the button that removes it), and a chosen part the ring does not show stays listed with a button that removes it. The
// interactive side (hover, the box that stays open on the way from the segment to its button, click, Escape) is measured with real mouse and key events in dev/harness/ui-review-modular-cloning-ring-info-box-states.mjs;
// here are the parts that are static markup or plain arithmetic.
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { NotOnRingList, PartBoxContent, SlotBoxContent } from './RingStage'
import SlotRing, { segmentAnchor } from './SlotRing'
import { slotRingOf } from './slotRingModel'
import { OH } from './syntheticParts'

const link = (partId: string, left: string, right: string) => ({ partId, left, right })
const names = (id: string) => `plasmid ${id}`
const model = slotRingOf(GREENGATE_SYSTEM, [link('a', OH.A, OH.B), link('b', OH.B, OH.C), link('v', OH.G, OH.A)], names)
const label = (o: string) => (o === OH.A ? 'A' : o === OH.B ? 'B' : o === OH.C ? 'C' : o === OH.G ? 'G' : o)

describe('the ring as a picture and as something that answers', () => {
  it('draws a plus sign in every empty slot and in no filled one', () => {
    const h = renderToStaticMarkup(<SlotRing model={model} size={400} />)
    // four empty slots (C to D, D to E, E to F, F to G)
    expect((h.match(/stroke-linecap="round"/g) ?? []).length).toBe(4)
  })

  it('makes every segment a button that names its slot and its state, once it has something to answer with', () => {
    const picture = renderToStaticMarkup(<SlotRing model={model} size={400} />)
    expect(picture).not.toContain('role="button"')
    const h = renderToStaticMarkup(<SlotRing model={model} size={400} onSegment={() => {}} onHover={() => {}} />)
    expect((h.match(/role="button"/g) ?? []).length).toBe(model.segments.length)
    expect(h).toContain('aria-label="A to B: plasmid a"')
    expect(h).toContain('aria-label="C to D: empty"')
    // reachable with the keyboard, drawn as something to click
    expect((h.match(/tabindex="0"/g) ?? []).length).toBe(model.segments.length)
    expect(h).toContain('cursor:pointer')
  })

  it('draws the segment under the pointer lifted and the one that was clicked with a heavier outline', () => {
    const plain = renderToStaticMarkup(<SlotRing model={model} size={400} onSegment={() => {}} />)
    const hovered = renderToStaticMarkup(<SlotRing model={model} size={400} onSegment={() => {}} hoverIndex={0} />)
    const pinned = renderToStaticMarkup(<SlotRing model={model} size={400} onSegment={() => {}} pinnedIndex={0} />)
    expect(plain).not.toContain('#3f8fdc')
    expect(hovered).toContain('#3f8fdc')
    expect(hovered).toContain('stroke-width="1.8"')
    expect(pinned).toContain('stroke-width="2.6"')
    expect(pinned).toContain('aria-pressed="true"')
  })

  it('lets a part be removed with Delete and a segment be answered with Enter or Space (the handler is wired)', () => {
    const source = readFileSync(join(__dirname, 'SlotRing.tsx'), 'utf8')
    expect(source).toMatch(/e\.key === 'Delete' \|\| e\.key === 'Backspace'/)
    expect(source).toContain('isActivationKey(e)')
  })
})

describe('where the box beside a segment stands', () => {
  it('lies level with the middle of the segment, beyond the names of the overhangs on the side of the ring the segment is on, and never over the ring', () => {
    const size = 400
    const c = size / 2
    const first = segmentAnchor(model, size, 0) // A to B: the upper right
    const vector = segmentAnchor(model, size, model.segments.length - 1) // G to A: the upper left
    expect(first.right).toBe(true)
    expect(vector.right).toBe(false)
    const reach = size * 0.445 + 14 // the names of the overhangs lie at 0.445 of the size from the centre, and are as wide as a letter
    for (const a of [first, vector]) {
      expect(Math.hypot(a.edge.x - c, a.edge.y - c)).toBeGreaterThan(size * 0.36) // the line starts outside the ring
      expect(Math.abs(a.box.x - c)).toBeGreaterThanOrEqual(reach - 0.001) // the box starts beyond the names
    }
    expect(first.box.x).toBeGreaterThan(c)
    expect(vector.box.x).toBeLessThan(c)
  })

  it('keeps a box of a segment low on the ring clear of the name of the overhang beside it (the slot D to E of the ring of GreenGate)', () => {
    const size = 440
    const c = size / 2
    const m = slotRingOf(GREENGATE_SYSTEM, [link('a', OH.A, OH.B)], names)
    const i = m.segments.findIndex((s) => s.kind === 'empty' && s.from === 3) // D to E, in the lower right
    const a = segmentAnchor(m, size, i)
    const angleOfD = -Math.PI / 2 + (3 / 8) * Math.PI * 2
    const nameD = { x: c + size * 0.445 * Math.cos(angleOfD), y: c + size * 0.445 * Math.sin(angleOfD) }
    // the name of D lies left of the box: the box starts beyond the right edge of the name
    expect(a.box.x).toBeGreaterThan(nameD.x + 6)
  })
})

describe('the boxes', () => {
  const row = { id: 'b', name: '009 (pGGB001)', left: OH.B, right: OH.C, length: 813, span: '1,280-2,092' }
  const part = (over: Partial<Parameters<typeof PartBoxContent>[0]> = {}) =>
    renderToStaticMarkup(<PartBoxContent name="009 (pGGB001)" slot="B to C" row={row} label={label} annotated onAnnotate={() => {}} onRemove={() => {}} {...over} />)

  it('names the part, the overhangs it stands between, its length and its position where the ring is closed', () => {
    const h = part()
    expect(h).toContain('009 (pGGB001)')
    expect(h).toContain('B to C')
    expect(h).toContain('813 bp')
    expect(h).toContain('position 1,280-2,092')
  })

  it('says "reversed" for a part the ring has turned, and leaves the position out while the ring is open', () => {
    expect(part({ row: { ...row, reversed: true } })).toContain('B to C (reversed)')
    const open = part({ row: { ...row, span: undefined } })
    expect(open).toContain('813 bp')
    expect(open).not.toContain('position')
  })

  it('carries the switch of the part (one component, one set of words) and the button that removes it', () => {
    const h = part()
    expect(h).toContain('Annotate part')
    expect(h).toContain('type="checkbox"')
    expect(h).toContain('checked=""')
    expect(part({ annotated: false })).not.toContain('checked=""')
    expect(h).toContain('>Remove</button>')
  })

  it('falls back to the slot where the window knows nothing more of the part', () => {
    const h = part({ row: undefined })
    expect(h).toContain('B to C')
    expect(h).not.toMatch(/\d bp/)
  })

  it('names an empty slot and says what a click on it does, and carries neither the switch nor the button', () => {
    const h = renderToStaticMarkup(<SlotBoxContent slot="D to E" firstSeam="D" />)
    expect(h).toContain('D to E')
    expect(h).toContain('No part yet. A click lists the fragments that start at D.')
    expect(h).not.toContain('Remove')
    expect(h).not.toContain('checkbox')
  })
})

describe('a chosen part the ring does not show', () => {
  it('stays listed, each with a button that removes it, and the list is not there where nothing is left out', () => {
    expect(renderToStaticMarkup(<NotOnRingList parts={[]} onRemove={() => {}} />)).toBe('')
    const h = renderToStaticMarkup(
      <NotOnRingList
        parts={[
          { id: 'x', name: '066 (pAM756)' },
          { id: 'y', name: '081 (pKE010)' },
        ]}
        onRemove={() => {}}
      />,
    )
    expect(h).toContain('Not on the ring:')
    expect(h).toContain('066 (pAM756)')
    expect(h).toContain('aria-label="Remove 081 (pKE010)"')
    expect((h.match(/title="Remove"/g) ?? []).length).toBe(2)
  })
})

describe('the window', () => {
  const view = readFileSync(join(__dirname, 'GoldenGateView.tsx'), 'utf8')
  it('has no table of the assembly any more: the ring is its view, and the parts it does not show are listed', () => {
    expect(view).not.toContain('assemblyTable')
    expect(view).not.toContain('<th style={toolTh}>Overhangs</th>')
    expect(view).toContain('<RingStage')
    expect(view).toContain('notOnRing={notOnRing}')
    // a part is removed from the ring or from the list of the parts it does not show, by the one `remove`
    expect(view).toContain('onRemove={remove}')
  })
})
