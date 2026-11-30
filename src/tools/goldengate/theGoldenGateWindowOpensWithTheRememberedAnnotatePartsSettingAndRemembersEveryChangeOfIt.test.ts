// Requirement of 29.11.2026 (after the same wish for the Designer): the setting "Annotate parts" of the Golden Gate window is remembered in local storage. The window cannot be mounted in vitest's node
// environment (it needs the library index and the folder set), so the wiring is a source guard; the behaviour of the pieces is tested in ui/theRememberedAnnotateSettingFollowsEveryChange….test.tsx, and the
// live check is the hidden-window run of the packaged build.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const view = readFileSync(resolve(__dirname, 'GoldenGateView.tsx'), 'utf8')

describe('the Golden Gate window', () => {
  it('opens with the setting of its file where it was opened from one, else with the remembered setting', () => {
    expect(view).toContain('useState(() => openingAnnotateParts(saved?.list.annotateParts))')
    expect(view).not.toMatch(/useState\(saved\?\.list\.annotateParts \?\? true\)/)
  })

  it('remembers every change of its setting: the one hook, with its own key', () => {
    expect(view).toContain('useRememberAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY, annotateParts)')
  })

  it('has no second way to write the remembered setting', () => {
    expect(view).not.toContain('writeRememberedAnnotateSetting')
    expect(view).not.toContain('localStorage')
  })
})
