// Issue #120 — the caret's horizontal nudge and its CSS width are ONE quantity, kept in two files.
//
// A caret names the boundary BETWEEN two bases, so its middle has to sit on that boundary: the
// element starts half its own width to the left. OVE subtracted the FULL width (2 px) instead of
// half, so every caret in the app was drawn 1 px left of the base it named — constant at every
// position and every zoom, which is exactly how it was reported after the glyph-spacing drift had
// already been fixed (the offset is the same everywhere, at the first and the last nucleotide of the row).
//
// This is the same drift guard as rowSpacerHeight.test.ts, and for the same reason: a number that
// has to match a CSS rule in a patched dependency is a number nobody re-checks — including in the
// stale-patch case, where the checked-in patch is right and node_modules never received it (#38).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const OVE_CSS = resolve(root, 'node_modules/@teselagen/ove/ove.css')
const BUNDLE = resolve(root, 'node_modules/@teselagen/ove/index.es.js')
const PATCH = resolve(root, 'vendor/ove/index.es.js')

/** `.veRowViewCaret { … width: 2px … }` -> 2 */
function cssCaretWidth(css: string): number | null {
  const rule = /\.veRowViewCaret\s*\{([^}]*)\}/.exec(css)
  if (!rule) return null
  const w = /(?:^|[^-])width:\s*(\d+(?:\.\d+)?)px/.exec(rule[1])
  return w ? Number(w[1]) : null
}

/** `const seqEditorCaretHalfWidth = 1;` -> 1 */
function nudge(js: string): number | null {
  const m = /seqEditorCaretHalfWidth\s*=\s*(\d+(?:\.\d+)?)/.exec(js)
  return m ? Number(m[1]) : null
}

describe('caret placement: the nudge is half the caret width', () => {
  const width = existsSync(OVE_CSS) ? cssCaretWidth(readFileSync(OVE_CSS, 'utf8')) : null

  it('ove.css states an explicit caret width', () => {
    if (!existsSync(OVE_CSS)) return // dependency-free checkout
    expect(width).not.toBeNull()
  })

  it('the OVE fork source nudges by half of it', () => {
    const patch = readFileSync(PATCH, 'utf8')
    expect(nudge(patch)).toBe(width == null ? nudge(patch) : width / 2)
    // and the value it replaces is gone from what the patch leaves behind
    const surviving = patch
      .split('\n')
      .filter((l) => !l.startsWith('-'))
      .join('\n')
    expect(surviving).not.toMatch(/\* charWidth2 - 2\b/)
  })

  it('the INSTALLED bundle nudges by half of it (catches an unapplied patch)', () => {
    if (!existsSync(BUNDLE)) return
    const js = readFileSync(BUNDLE, 'utf8')
    expect(nudge(js)).toBe(width == null ? nudge(js) : width! / 2)
    expect(js).toContain('* charWidth2 - seqEditorCaretHalfWidth')
    expect(js).not.toMatch(/\(caretPosition2 - row\.start\) \* charWidth2 - 2\b/)
  })
})
