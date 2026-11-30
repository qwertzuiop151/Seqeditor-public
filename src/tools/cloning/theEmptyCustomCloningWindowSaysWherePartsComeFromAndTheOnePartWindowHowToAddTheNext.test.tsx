// UI prototype P4: Custom cloning, opened from a tile, held one muted sentence in a window 2000 px wide, and the way parts get in (right-click on a map: Add to Custom cloning) was stated
// nowhere else; after the first part the sentence vanished, replaced by "At least two parts close into a circle." Now one sentence says how parts are added (no numbered steps: the labelled blue button
// carries the first one), and one part says how the next is added. The real PartsColumn is drawn (server rendering); the button is pressed on the DOM stand-in.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, pageText } from '../../workspace/headlessDomNodesForComponentTests'
import { registerQuickOpenFocus } from '../../workspace/quickOpenFocus'
import PartsColumn from './PartsColumn'
import type { AssemblyPart } from './assemblyParts'
import { NoPartsYet, OnePartSoFar } from './PartsEmptyState'

const column = (parts: AssemblyPart[]) => renderToStaticMarkup(createElement(PartsColumn, { parts, plan: null, pins: {}, onPin: () => undefined, overhangsChoosable: true }))
const part: AssemblyPart = { id: 'p1', name: 'DsRed2', sequence: 'ACGT'.repeat(40), source: 'pDC011.sbd: 919-1559' }

describe('the Parts column of an empty Custom cloning window', () => {
  it('says how parts are added, in one sentence and not as numbered steps, and the button that opens a construct follows it', () => {
    const markup = column([])
    expect(markup).toContain('Parts are added from the map of an open construct: right-click a selection or feature and choose Add to Custom cloning.')
    expect(markup).not.toContain('<ol')
    expect(markup.indexOf('Parts are added from the map')).toBeLessThan(markup.indexOf('Open a construct…'))
  })

  it('the button of the first step is the one blue button, and it is not there once a part exists', () => {
    const markup = column([])
    expect(markup.match(/bp3-intent-primary/g)?.length).toBe(1)
    expect(markup).toMatch(/<button[^>]*bp3-intent-primary[^>]*>Open a construct…<\/button>/)
    expect(column([part])).not.toContain('Parts are added from the map of an open construct')
    expect(column([part])).not.toContain('Open a construct…')
  })

  it('the old muted sentence is gone', () => {
    expect(column([])).not.toContain('No parts yet.')
  })
})

describe('the window with one part', () => {
  it('says how the next part is added, where the plan will appear', () => {
    expect(renderToStaticMarkup(createElement(OnePartSoFar))).toContain('1 part. At least two parts close into a circle; add another with Add to Custom cloning in the right-click menu of a selection or feature on a map.')
  })
})

describe('"Open a construct…" puts the caret in the field of the top bar', () => {
  const mounted: Array<{ unmount: () => Promise<void> }> = []
  afterEach(async () => {
    for (const m of mounted.splice(0)) await m.unmount()
    registerQuickOpenFocus(null)
  })

  it('it calls the one seam that reaches the Quick-open field', async () => {
    let focused = 0
    registerQuickOpenFocus(() => {
      focused++
      return true
    })
    mounted.push(await mount(createElement(NoPartsYet)))
    const button = everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === 'Open a construct…')!
    await settled(() => void dom.fire(button, 'click'))
    expect(focused).toBe(1)
    expect(pageText()).toContain('Parts are added from the map of an open construct')
  })
})
