// The Digest window's Manual view follows the enzyme set: a custom enzyme created while it is open is listed at once, and one redefined
// under the same name is digested with its new site (whole-app review packet 3, enzymes-data-and-logic-10 and digest-07: the list was
// read once at mount; the catalogue rule "The ENZYME SET a view draws from: subscribe, never read once").
//
// The real ManualDigestPanel is mounted with react-dom on the DOM stand-in. There is no Worker in node, so the panel takes the
// synchronous cut-site scan, as it does in a host without one.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { describe, expect, it } from 'vitest'
import { installLocalStorageMock } from '../../enzymes/localStorageMock'
import { buildEnzyme } from '../../enzymes/enzymeData'
import { mergeCustomEnzymes } from '../../enzymes/enzymeStorage'
import { ENZYMES_CHANGED_EVENT } from '../../enzymes/enzymeEvents'
import { resetCutsiteCache } from '../../seqview/cutsiteCacheBridge'

installLocalStorageMock()
// the panel scrolls a pre-ticked row into view through querySelector, which the stand-in does not have: nothing to scroll to here
;(shim as { Element: { prototype: Record<string, unknown> } }).Element.prototype.querySelector = () => null
const { default: ManualDigestPanel } = await import('./ManualDigestPanel')

type N = { tagName?: string; childNodes: N[]; textContent: string; attributes?: Record<string, string> }
const dom = shim as { document: { body: N }; window: { dispatchEvent(e: Event): void } }
const all = (n: N, out: N[] = []): N[] => {
  out.push(n)
  for (const c of n.childNodes ?? []) all(c, out)
  return out
}
const listText = () => all(dom.document.body).find((n) => n.attributes?.role === 'listbox')?.textContent ?? ''
const define = (site: string) => {
  mergeCustomEnzymes({ mycut: buildEnzyme({ name: 'MyCut', site, topSnipOffset: 1, bottomSnipOffset: 7 }) })
  return settled(() => dom.window.dispatchEvent(new Event(ENZYMES_CHANGED_EVENT)))
}

// 3000 bp with GTTAAC once (at 1000) and CAATTG twice (at 500 and 2000), no other occurrence of either.
let s = ''
for (let i = 0; i < 3000; i++) s += 'ACGT'[(i * 7 + (i >> 3)) % 4]
s = s.replace(/GTTAAC|CAATTG/g, 'AAAAAA')
const put = (q: string, at: number, site: string) => q.slice(0, at) + site + q.slice(at + site.length)
const SEQ = put(put(put(s, 1000, 'GTTAAC'), 500, 'CAATTG'), 2000, 'CAATTG')

describe('Manual digest and the enzyme set', () => {
  it('lists a custom enzyme created while open, and digests a redefined one with its new site', async () => {
    resetCutsiteCache()
    let chosen: string[] = []
    const plasmids = [{ title: 'p1', sequence: SEQ, circular: true }]
    const el = () => <ManualDigestPanel plasmids={plasmids} chosen={chosen} onChosenChange={(n) => (chosen = n)} />
    const m = await mount(el())
    expect(listText()).not.toContain('MyCut')
    await define('GTTAAC')
    expect(listText()).toContain('MyCut')
    expect(listText()).toMatch(/MyCut\s*\(1×\)/)
    chosen = ['MyCut']
    await m.render(el())
    expect(dom.document.body.textContent).toContain('1 fragment')
    // redefined under the same name: two sites now
    await define('CAATTG')
    expect(listText()).toMatch(/MyCut\s*\(2×\)/)
    expect(dom.document.body.textContent).toContain('2 fragments')
    await m.unmount()
  })
})
