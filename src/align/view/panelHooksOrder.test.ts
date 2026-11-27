// AlignmentPanel returned early (no alignment) BEFORE five of its hooks: the hook count then differs
// between renders, which React answers with a crash (#310), the failure that took LinearMap down on
// 2026-11-03. Latent while the panel is remounted on every run; pinned so it cannot become real.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = readFileSync(resolve(__dirname, 'AlignmentPanel.tsx'), 'utf8')
const body = src.slice(src.indexOf('export default function AlignmentPanel'))

describe('AlignmentPanel calls every hook before it can return', () => {
  it('the empty-alignment return comes after the last hook of the component', () => {
    const ret = body.search(/\n {2}if \(alignments\.length === 0[^\n]*return null/)
    expect(ret, 'the empty-alignment return is gone, the scan is broken').toBeGreaterThan(0)
    // hooks called at the component's top level (two-space indentation)
    const hooks = [...body.matchAll(/\n {2}(?:const [^=\n]+= )?use(?:Memo|Callback|Effect|LayoutEffect|State|Ref)\b/g)].map((m) => m.index!)
    expect(hooks.length).toBeGreaterThan(10)
    expect(Math.max(...hooks)).toBeLessThan(ret)
  })
})
