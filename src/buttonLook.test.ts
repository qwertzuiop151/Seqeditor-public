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
    expect(ruleOf(`${SEL}:disabled`)).toMatch(/background-color: rgba\(57, 75, 89, 0\.5\) !important/)
  })

  it('the values are those of the ordinary dark button, named once', () => {
    expect(css).toMatch(/--button-bg: #394b59;/)
    expect(css).toMatch(/--button-bg-hover: #30404d;/)
    expect(css).toMatch(/--button-bg-active: #202b33;/)
  })

  it('a button with an intent keeps its own look (blue is the main action) and so does the close cross of a dialog', () => {
    // The selector excludes both; a rule that painted them too would make the blue button grey.
    expect(SEL).toContain(":not([class*='bp3-intent-'])")
    expect(SEL).toContain(':not(.bp3-dialog-close-button)')
    expect(css).not.toMatch(/\.bp3-dark \.bp3-button\.bp3-minimal \{/)
  })

})
