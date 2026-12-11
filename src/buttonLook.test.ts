// EVERY BUTTON HAS ONE LOOK (19.11.2026, on Change plasmids, Feedback, the question mark and the module
// buttons of the toolbar: nothing showed that they were buttons one can press; look "D" was chosen,
// like File and Save, from five rendered side by side). Blueprint's `bp3-minimal` therefore has no look of its own
// in this app: ONE rule in index.css draws it as the ordinary dark button. This guard pins that the rule is there
// and whole; that it is APPLIED is measured in the built app (dev/harness/ui-review-toolbar-pins-and-button-look.mjs:
// every button of the toolbar and Change plasmids have one computed background).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const SEL = ".bp3-dark .bp3-button.bp3-minimal:not([class*='bp3-intent-']):not(.bp3-dialog-close-button)"

/** The declarations of the rule whose selector list contains `selector` exactly as one of its selectors. */
function ruleOf(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((s) => s.trim())
    if (selectors.includes(selector)) return m[2]
  }
  return ''
}

describe('one look for every button', () => {
  it('a minimal button at rest is drawn with the background, sheen, edge and text colour of the ordinary button', () => {
    const rest = ruleOf(SEL)
    expect(rest).toMatch(/background-color: var\(--button-bg\) !important/)
    expect(rest).toMatch(/background-image: var\(--button-sheen\) !important/)
    expect(rest).toMatch(/box-shadow: var\(--button-edge\) !important/)
    expect(rest).toMatch(/color: var\(--button-text\) !important/)
  })

  it('it has a hover, a pressed and a disabled state of its own (a look without them reads as a label)', () => {
    expect(ruleOf(`${SEL}:hover`)).toMatch(/--button-bg-hover/)
    expect(ruleOf(`${SEL}:active`)).toMatch(/--button-bg-active/)
    expect(ruleOf(`${SEL}:disabled`)).toMatch(/background-color: var\(--button-bg-off\) !important/)
    expect(ruleOf(`${SEL}:disabled`)).toMatch(/outline: 1px dashed var\(--button-dash-off\) !important/)
  })

  it('the values are those of the ordinary dark button, named once', () => {
    expect(css).toMatch(/--button-bg: #394b59;/)
    expect(css).toMatch(/--button-bg-hover: #30404d;/)
    expect(css).toMatch(/--button-bg-active: #202b33;/)
  })

  it('pressable buttons have a subtle neutral dark-grey edge (never blue) and off-white text, disabled buttons are flat, dim and dashed, and Tools-menu pin toggles stay unoutlined', () => {
    expect(css).toMatch(/--button-edge: inset 0 0 0 1px #636d78/)
    expect(css).toMatch(/--button-text: #eef2f6;/)
    const PLAIN = ".bp3-dark .bp3-button:not(.bp3-minimal):not([class*='bp3-intent-']):not(.app-data-link):not(.bp3-dialog-close-button):not(.app-bar-library__pin):not(:disabled):not(.bp3-disabled)"
    expect(ruleOf(PLAIN)).toMatch(/box-shadow: var\(--button-edge\) !important/)
    const OFF = ".bp3-dark .bp3-button:not(.bp3-minimal):not([class*='bp3-intent-']):not(.app-data-link):not(.bp3-dialog-close-button):disabled"
    expect(ruleOf(OFF)).toMatch(/outline: 1px dashed var\(--button-dash-off\) !important/)
    // a state is never told by colour alone: the greyed button is dashed
    expect(ruleOf(OFF)).toMatch(/dashed/)
    // Tools-menu pin buttons must NOT inherit the button edge box-shadow
    expect(ruleOf('.bp3-dark .bp3-button.app-bar-library__pin.is-pinned')).toMatch(/box-shadow: none/)
  })

  it('a button with an intent keeps its own look (blue is the main action) and so does the close cross of a dialog', () => {
    // The selector excludes both; a rule that painted them too would make the blue button grey.
    expect(SEL).toContain(":not([class*='bp3-intent-'])")
    expect(SEL).toContain(':not(.bp3-dialog-close-button)')
    expect(css).not.toMatch(/\.bp3-dark \.bp3-button\.bp3-minimal \{/)
  })

})

// UI prototype G1 (28.11.2026, the user's prototype item): EXACTLY ONE extra look, gold, for the buttons through which the user's own
// data comes in, drawn only by src/ui/DataLinkButton.tsx. Blue (#61) wins over it: the component sets the intent INSTEAD of the class.
describe('the one extra look: gold data-link buttons (G1)', () => {
  const GOLD = ".bp3-dark .bp3-button.app-data-link:not([class*='bp3-intent-'])"
  it('the gold rule exists, with the colours named in chromeColors.ts', async () => {
    const c = await import('./ui/chromeColors')
    expect(ruleOf(GOLD)).toContain(`background-color: ${c.DATA_LINK_GOLD} !important`)
    expect(ruleOf(GOLD)).toContain(`color: ${c.DATA_LINK_TEXT} !important`)
    expect(ruleOf(`${GOLD}:hover`)).toContain(`background-color: ${c.DATA_LINK_GOLD_HOVER} !important`)
    expect(ruleOf(`${GOLD}:active`)).toContain(`background-color: ${c.DATA_LINK_GOLD_ACTIVE} !important`)
  })
  it('the class is set by the one component only, and a next step is blue instead of gold', async () => {
    const { dataLinkClassName, dataLinkLabel } = await import('./ui/DataLinkButton')
    expect(dataLinkClassName(false)).toBe('bp3-button bp3-icon-folder-new app-data-link')
    expect(dataLinkClassName(true)).toBe('bp3-button bp3-icon-folder-new bp3-intent-primary')
    expect(dataLinkLabel('reads')).toBe('Add reads…')
    // the link exists: normal look, gold icon only; blue still wins over both
    expect(dataLinkClassName(false, 'normal', true)).toBe('bp3-button bp3-icon-folder-new app-data-link--linked')
    expect(dataLinkClassName(true, 'normal', true)).toBe('bp3-button bp3-icon-folder-new bp3-intent-primary')
    expect(ruleOf(".bp3-dark .bp3-button.app-data-link--linked:not([class*='bp3-intent-'])::before")).toContain('color: #c9952c !important')
    expect(ruleOf(".bp3-dark .bp3-button.app-data-link--linked:not([class*='bp3-intent-'])")).toBe('')
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const root = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(n) && !/\.test\./.test(n) && !p.endsWith(join('ui', 'DataLinkButton.tsx')) && /['\s]app-data-link(--linked)?['\s]/.test(readFileSync(p, 'utf8'))) offenders.push(p)
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })
})
