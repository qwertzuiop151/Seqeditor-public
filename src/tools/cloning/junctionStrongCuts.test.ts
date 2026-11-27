// The cut of the enzyme is drawn as a clear line on the junction lines, centred on the letters, and only there. OVE lays its cut strokes on the band
// of the row while the letters sit at 3/4 of it, so they were shifted down; the junction lines ask for strokes that cover the letters of their strand
// and a connector in the gap between the rows. The rule is scoped to a class that only a view that asks for it carries, so a map and the "Enzymes
// cutting here" dialog keep OVE's own look. The view is a React component the node environment cannot mount: the wiring is read from the sources,
// the drawing is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../../..')
const css = readFileSync(resolve(root, 'src/index.css'), 'utf8')
const view = readFileSync(resolve(root, 'src/enzymes/EmbeddedSequenceView.tsx'), 'utf8')
const lines = readFileSync(resolve(root, 'src/tools/cloning/JunctionLines.tsx'), 'utf8')
const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')
const translation = readFileSync(resolve(root, 'src/seqview/oveTranslation.ts'), 'utf8')

describe('the cut line of a junction line', () => {
  it('the junction lines ask for it, the view adds its class only when asked, and the dialog never asks', () => {
    expect(lines).toMatch(/^\s*strongCuts\s*$/m)
    expect(view).toMatch(/strongCuts \? 'enzsel-seqview seqview-strong-cuts' : 'enzsel-seqview'/)
    expect(selection).not.toMatch(/strongCuts/)
  })

  it('the strokes and the connector are restyled under the scoped class and centred from the glyph size and the band', () => {
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snip \{[^}]*width: var\(--cut-w\) !important/)
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snip \{[^}]*top: calc\(var\(--seq-row-band, 15\) \* 0\.75px - var\(--seq-char-font, 16\.7\) \* 0\.72px - 1\.5px\)/)
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snipConnector \{[^}]*top: calc\(1\.5px - var\(--seq-row-band, 15\) \* 0\.25px/)
  })

  it('the connector runs from the outer edge of one stroke to the outer edge of the other, so the three pieces meet flush', () => {
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snipConnector \{[^}]*box-sizing: content-box !important/)
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snipConnector \{[^}]*margin-left: calc\(var\(--cut-w\) \/ -2\) !important/)
    expect(css).toMatch(/\.seqview-strong-cuts \.veRowViewCutsite\.snipConnector \{[^}]*padding-right: var\(--cut-w\)/)
  })

  it('no rule of ours restyles the cut strokes for every view', () => {
    const unscoped = css.split('\n').filter((l) => /^\.veRowViewCutsite/.test(l.trim()))
    expect(unscoped).toEqual([])
  })

  it('the band of a sequence row is published beside the glyph size, so the CSS can find the letters', () => {
    expect(translation).toMatch(/setProperty\('--seq-row-band', String\(sequenceRowHeight\(width\)\)\)/)
  })
})
