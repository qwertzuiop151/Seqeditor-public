// Guards the two window globals the app sets before OVE loads (src/shimGlobal.ts):
// (1) `global` shim so OVE's Node-oriented deps don't ReferenceError in the browser,
// (2) issue #44 `tg_allowNonStandardGenbankTypes` so OVE's tidyUpAnnotation stops silently
//     rewriting non-standard SeqBuilder types (PCR_primer) to misc_feature.
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('shimGlobal — window globals set before OVE loads', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('sets global + tg_allowNonStandardGenbankTypes (issue #44 preserves PCR_primer types)', async () => {
    const win = {} as Record<string, unknown>
    vi.stubGlobal('window', win)
    await import('./shimGlobal')
    expect(win.global).toBe(win)
    expect(win.tg_allowNonStandardGenbankTypes).toBe(true)
  })
})
