// A window pill closes with the middle mouse button, like a browser tab. The test is a source guard
// (the workspace cannot be mounted in the node test environment): the pill must handle the
// middle press AND go through requestClose, so a window with unsaved edits still asks first.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')
const pill = src.slice(src.indexOf('className={`app-window-pill'), src.indexOf('app-window-pill__name'))

describe('window pill', () => {
  it('closes on a middle click through the guarded close, not through forceClose', () => {
    expect(pill).toContain('onAuxClick')
    expect(pill).toContain('e.button !== 1')
    expect(pill).toContain('requestClose(d.id)')
    expect(pill).not.toContain('forceClose')
  })

  it('swallows the middle press so the autoscroll cursor does not start, and says so in its tooltip', () => {
    expect(pill).toContain('onMouseDown')
    expect(pill).toContain('middle-click to close')
  })
})
