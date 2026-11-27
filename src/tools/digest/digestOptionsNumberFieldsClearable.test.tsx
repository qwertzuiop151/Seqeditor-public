// The Digest options "Results shown", "Min. bands" and "Max. bands" can be cleared and retyped: Backspace twice and 5 gives 5, not 15
// (whole-app review packet 3, digest-05: every keystroke committed Math.max(1, ...), so the emptied field showed 1 and the typed 5 made
// 15). The minimum 1 still holds: a draft below it is not applied, and leaving the field shows the value in force.
//
// The real DigestOptionsControls is mounted with react-dom on the DOM stand-in (headlessDomForComponentTests.ts). The stand-in's document
// has no `oninput`, so react-dom would decide at load that the input event is unsupported; it is declared before react-dom loads.
import { vi } from 'vitest'
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const s = await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')
  ;(s.document as { oninput?: null }).oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import DigestOptionsControls from './DigestOptionsControls'
import { DEFAULT_DIGEST_OPTIONS, type DigestOptions } from './digestModel'

type N = { tagName?: string; childNodes: N[]; value?: string; type?: string; textContent: string; parentNode?: N }
const dom = shim as { document: { body: N }; fire(t: unknown, type: string, props?: Record<string, unknown>): unknown }
const all = (n: N, out: N[] = []): N[] => {
  out.push(n)
  for (const c of n.childNodes ?? []) all(c, out)
  return out
}
/** The input inside the label whose caption is `caption`. */
const field = (caption: string) => {
  const label = all(dom.document.body).find((n) => n.tagName === 'LABEL' && n.childNodes[0]?.textContent === caption)!
  return all(label).find((n) => n.tagName === 'INPUT')!
}

let opts: DigestOptions = DEFAULT_DIGEST_OPTIONS
function Host() {
  const [v, setV] = useState<DigestOptions>({ ...DEFAULT_DIGEST_OPTIONS, topN: 10, minFrags: 3, maxFrags: 8 })
  opts = v
  return <DigestOptionsControls value={v} onChange={setV} />
}
async function typeInto(caption: string, text: string) {
  const el = field(caption)
  el.type = 'number'
  el.value = text
  await settled(() => void dom.fire(el, 'input', {}))
}

describe('Digest options number fields', () => {
  for (const [caption, key, before] of [
    ['Results shown', 'topN', 10],
    ['Min. bands', 'minFrags', 3],
    ['Max. bands', 'maxFrags', 8],
  ] as const) {
    it(`${caption}: cleared and retyped gives the typed number`, async () => {
      const m = await mount(<Host />)
      expect(opts[key]).toBe(before)
      const shown = String(before)
      await typeInto(caption, shown.slice(0, -1)) // Backspace
      if (shown.length > 1) await typeInto(caption, '') // Backspace again
      expect(field(caption).value).toBe('')
      await typeInto(caption, '5')
      expect(opts[key]).toBe(5)
      expect(field(caption).value).toBe('5')
      // below the minimum: not applied, and leaving the field shows the value in force
      await typeInto(caption, '0')
      expect(opts[key]).toBe(5)
      await settled(() => void dom.fire(field(caption), 'focusout', {}))
      expect(field(caption).value).toBe('5')
      await m.unmount()
    })
  }
})
