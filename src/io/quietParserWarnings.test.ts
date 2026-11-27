// Issue #156: bio-parsers' own warning toast must stay silent while the library search reads a
// folder, and must still appear when a single file is opened (the control).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { QUIET_PARSE_GLOBAL, withQuietParserWarnings } from './quietParserWarnings'

const g = globalThis as unknown as { window?: Record<string, unknown> }
let toasts: string[] = []

beforeEach(() => {
  toasts = []
  g.window = { toastr: { warning: (m: string) => toasts.push(m), error() {}, success() {}, info() {} } }
})
afterEach(() => {
  delete g.window
})

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Text with characters that are not bases: the parser removes them and warns.
const junk = () => new File(['>read 1 (2020)\nACGTACGTAC GTACGTxyz 123\n'], 'consensus.seq')

describe('parser warning toasts (#156)', () => {
  it('the installed bio-parsers carries the gate (stale-patch guard)', () => {
    const src = readFileSync(new URL('../../node_modules/@teselagen/bio-parsers/index.js', import.meta.url), 'utf8')
    expect(src).toContain(`window.${QUIET_PARSE_GLOBAL} > 0) return;`)
  })

  it('a single open still shows the warning (control)', async () => {
    await parseSequenceFile(junk())
    await wait(300)
    expect(toasts.length).toBe(1)
  })

  it('a background read shows nothing, also after the debounce', async () => {
    await withQuietParserWarnings(async () => {
      for (let i = 0; i < 5; i++) await parseSequenceFile(junk())
    })
    await wait(300)
    expect(toasts).toEqual([])
    expect(g.window?.[QUIET_PARSE_GLOBAL]).toBe(0)
  })
})
