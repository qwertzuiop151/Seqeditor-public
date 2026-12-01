// The Save button inside an assembly or design window (ui/SaveWindowButton.tsx, his wish of 01.12.2026: a new user does not know that an assembly or a design can be saved). The button as it is drawn, its place in the
// action row of each window (after the button that carries the result out, before the setting "Annotate parts", in his order) and the one path to the save of the top bar. The click itself is driven in the real Golden Gate
// window by flow B14 of dev/golden-gate/golden-gate-end-to-end-window-behaviours.mjs and in the packaged build by the saved-windows gate.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import SaveWindowButton from './SaveWindowButton'
import { SAVE_ACTIVE_WINDOW_EVENT } from '../workspace/topBarEvents'

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('the Save button of a window', () => {
  it('is a normal button with the disk icon and the noun of what the window holds, not blue: saving is never the next required step', () => {
    const assembly = renderToStaticMarkup(<SaveWindowButton what="assembly" />)
    expect(assembly).toMatch(/<button[^>]*class="bp3-button bp3-small bp3-icon-floppy-disk"[^>]*>Save assembly<\/button>/)
    expect(assembly).not.toContain('bp3-intent-primary')
    expect(assembly).not.toContain('disabled')
    expect(assembly).toContain('title="Save this assembly as a file (Ctrl+S)"')
    expect(renderToStaticMarkup(<SaveWindowButton what="design" />)).toMatch(/>Save design<\/button>/)
  })

  it('is off with the reason the top bar gives while the window holds nothing a file could keep', () => {
    const blocked = renderToStaticMarkup(<SaveWindowButton what="assembly" blockedReason="Nothing to save: the window holds no plasmid." />)
    expect(blocked).toContain('disabled=""')
    expect(blocked).toContain('title="Nothing to save: the window holds no plasmid."')
  })

  it('asks the Workspace for the one save of the top bar through ONE event, which the Workspace answers with its doSave', () => {
    expect(SAVE_ACTIVE_WINDOW_EVENT).toBe('seqeditor:save-active-window')
    expect(src('./SaveWindowButton.tsx')).toContain('window.dispatchEvent(new Event(SAVE_ACTIVE_WINDOW_EVENT))')
    const ws = src('../workspace/Workspace.tsx')
    expect(ws).toMatch(/saveActiveWindowRef\.current = doSave/)
    expect(ws).toMatch(/window\.addEventListener\(SAVE_ACTIVE_WINDOW_EVENT, onSave\)/)
    expect(ws).toMatch(/window\.removeEventListener\(SAVE_ACTIVE_WINDOW_EVENT, onSave\)/)
  })

  it('stands in Golden Gate after Open product and before the setting Annotate parts, and says why it is off with the reason of the window', () => {
    const view = src('../tools/goldengate/GoldenGateView.tsx')
    const open = view.indexOf('Open product\n            </button>')
    const save = view.indexOf('<SaveWindowButton what="assembly"')
    const annotate = view.indexOf('<AnnotateAllButton')
    expect(open).toBeGreaterThan(0)
    expect(save).toBeGreaterThan(open)
    expect(annotate).toBeGreaterThan(save)
    expect(view).toContain('blockedReason={saveBlockedReason}')
    expect(view).toMatch(/const saveBlockedReason = goldenGateEmptyReason\(plasmidsNow\(\)\)/)
  })

  it('stands in Custom cloning after Open product and before the setting Annotate parts, with the reason of the window', () => {
    const result = src('../tools/cloning/PlanResult.tsx')
    const open = result.indexOf('Open product\n        </button>')
    const save = result.indexOf('<SaveWindowButton what="assembly"')
    const annotate = result.indexOf('<AnnotateAllButton')
    expect(open).toBeGreaterThan(0)
    expect(save).toBeGreaterThan(open)
    expect(annotate).toBeGreaterThan(save)
    expect(result).toContain('blockedReason={saveBlockedReason}')
    expect(src('../tools/cloning/CloningView.tsx')).toContain('saveBlockedReason={cloningEmptyReason(parts)}')
  })

  it('stands in the toolbar of the Designer, after Export GenBank', () => {
    const designer = src('../designer/DesignEditor.tsx')
    expect(designer.indexOf('<SaveWindowButton what="design" />')).toBeGreaterThan(designer.indexOf('Export GenBank\n          </button>'))
  })
})
