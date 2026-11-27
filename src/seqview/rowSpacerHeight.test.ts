// Drift guard for the click-jump root cause (2026-07-25).
//
// OVE's RowView renders its rows into a <ReactList type="variable" clearCache>. `clearCache` wipes
// every MEASURED row height on each re-render, so the list positions rows purely from an arithmetic
// model (`rowHeights` in the OVE bundle). The model's `spacer` entry duplicates, by hand, the value
// of `.veRowItemSpacer { height }` in ove.css.
//
// We override that rule to 16px in src/index.css (issue #52 row separator lines). While the model still
// said 10px it under-counted every row by 6px, and because a click re-renders RowView, the first
// click after any scroll re-positioned the whole list from the model — the row jumped out from under
// the cursor (-78px at row 39, -90px at row 41). The fix aligns the model; this test fails the build
// if CSS and model ever drift apart again — including the stale-patch case where the checked-in
// patch is correct but node_modules was never re-patched.
//
// Live check: dev/harness/rowview-scroll-jump.cjs must report VERDICT "PASS (no shift)".
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')

/** `.veRowView .veRowItemSpacer { height: 16px }` -> 16 */
function cssSpacerHeight(css: string): number | null {
  const rule = /\.veRowView\s+\.veRowItemSpacer\s*\{([^}]*)\}/.exec(css)
  if (!rule) return null
  const h = /height:\s*(\d+(?:\.\d+)?)px/.exec(rule[1])
  return h ? Number(h[1]) : null
}

/** `spacer: { height: 16 },` inside the rowHeights table -> 16 */
function modelSpacerHeight(js: string): number | null {
  const m = /^\+?\s*spacer:\s*\{\s*height:\s*(\d+(?:\.\d+)?)\s*\}/m.exec(js)
  return m ? Number(m[1]) : null
}

describe('row-view spacer height: CSS and OVE height model must agree', () => {
  const cssHeight = cssSpacerHeight(readFileSync(resolve(root, 'src/index.css'), 'utf8'))

  it('our CSS states an explicit spacer height', () => {
    expect(cssHeight).not.toBeNull()
  })

  it('the OVE fork source models the same height', () => {
    const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
    expect(modelSpacerHeight(patch)).toBe(cssHeight)
  })

  it('the INSTALLED OVE bundle models the same height (catches an unapplied patch)', () => {
    const bundle = resolve(root, 'node_modules/@teselagen/ove/index.es.js')
    if (!existsSync(bundle)) return // dependency-free checkout: the patch assertion above stands
    expect(modelSpacerHeight(readFileSync(bundle, 'utf8'))).toBe(cssHeight)
  })
})
