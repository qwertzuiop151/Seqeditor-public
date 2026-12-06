// The slide of the two OGDRAW drawings is well-formed XML whatever characters the annotation names and the title hold (whole-app review
// level C, finding c4-01).
//
// A name or title with a control character (a manual line break pasted from a word processor is U+000B in plain text, some PDFs give
// U+0002) went into the slide as it was: ppt/slides/slide1.xml was then not well-formed, the .pptx could not be opened, and the window
// said "Saved". XML 1.0 (Fifth Edition), production [2]: Char ::= #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF];
// a character outside it may not appear in a document, not even as a character reference.
//
// Real code: ogdrawSlide (the slide XML both OGDRAW drawings are written with) and ogdrawPptx.
import { describe, expect, it } from 'vitest'
import { ogdrawPptx, ogdrawSlide } from './ogdrawSlide'
import type { OgdrawDrawing } from '../ogdraw/ogdrawModel'

/** Every character XML 1.0 does not allow (the complement of production [2]); a lone surrogate counts as one. */
const NOT_XML_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

const BLACK = [0, 0, 0] as const
const drawing = (names: string[], title: string): OgdrawDrawing => ({
  width: 800,
  height: 400,
  primitives: [
    ...names.map((name, i) => ({ kind: 'box' as const, role: 'feature' as const, name, color: BLACK, x1: 10 + i * 40, y1: 100, x2: 40 + i * 40, y2: 120, lineWidth: 1, fill: true })),
    ...names.map((name, i) => ({ kind: 'text' as const, role: 'label' as const, name, color: BLACK, x: 10 + i * 40, y: 140, text: name, rotate: 0, align: 'left' as const, font: 'Helvetica', size: 10 })),
    { kind: 'text', role: 'title', color: BLACK, x: 400, y: 380, text: title, rotate: 0, align: 'center', font: 'Helvetica-Bold', size: 14 },
    { kind: 'circletext', role: 'label', name: names[0], color: BLACK, cx: 400, cy: 200, r: 80, angle: 90, text: names[0], font: 'Helvetica', size: 8, placement: 'outside' },
  ],
})

const NAMES = ['lacZ\u000Balpha', 'bla\u0001x', 'ori￿', 'rop￾z', 'cat\uD800y', 'aadA\u0009tab']

describe('the OGDRAW slide holds only characters XML allows', () => {
  it('control: a plain name and title give a slide without a forbidden character, the names in it as they are', () => {
    const { slideXml } = ogdrawSlide(drawing(['lacZ alpha', 'bla'], 'pTest linear map'))
    expect(NOT_XML_CHAR.test(slideXml)).toBe(false)
    expect(slideXml).toContain('<a:t>lacZ alpha</a:t>')
    expect(slideXml).toContain('name="feature lacZ alpha"')
  })

  it('names and a title with control characters, U+FFFE, U+FFFF and a lone surrogate give a slide without any of them', () => {
    const { slideXml } = ogdrawSlide(drawing(NAMES, 'pTest\u000Blinear map'))
    expect(slideXml.match(NOT_XML_CHAR)?.[0]?.codePointAt(0)?.toString(16)).toBeUndefined()
  })

  it('the letters around a removed character stay, in the shape names and in the texts', () => {
    const { slideXml } = ogdrawSlide(drawing(NAMES, 'pTest\u000Blinear map'))
    for (const [before, after] of [['lacZ', 'alpha'], ['bla', 'x'], ['rop', 'z'], ['cat', 'y'], ['pTest', 'linear map']]) {
      expect(slideXml).toMatch(new RegExp(`<a:t>${before}.${after}</a:t>`))
    }
    expect(slideXml).toMatch(/name="feature lacZ.alpha"/)
    // a tab is a character XML allows; it is not touched
    expect(slideXml).toContain('aadA\ttab')
  })

  it('the .pptx of a drawing with such names is written', () => {
    const bytes = ogdrawPptx([drawing(NAMES, 'pTest\u000Blinear map')], { title: 'pTest', fileName: 'pTest.gb', notes: [] })
    expect(bytes.length).toBeGreaterThan(1000)
  })
})
