// The Modules block of the start screen: the groups flow into at most three balanced columns and a group is never split between two columns (his choice "a" from the variants image, 03.12.2026). Before, one grid column
// per group with room for four columns left half the block empty. The layout itself is measured in the packaged build (dev/harness/ui-review-start-screen-modules-in-three-balanced-columns-packaged-build.mjs);
// this guards the two declarations it rests on and that the markup still wraps every group in the element they apply to.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const view = readFileSync(new URL('./WorkspaceEmptyState.tsx', import.meta.url), 'utf8')
/** The declarations of the rule whose selector is exactly `selector` (a class), or '' when there is none. */
const rule = (selector: string): string => {
  const at = css.search(new RegExp('(^|\\n)' + selector.replace('.', '\\.') + '\\s*\\{'))
  if (at < 0) return ''
  const open = css.indexOf('{', at)
  return css.slice(open + 1, css.indexOf('}', open))
}

describe('the modules block of the start screen', () => {
  it('flows the groups into at most three columns of at least 15 rem, with the gap of the old grid', () => {
    const groups = rule('.app-start__groups')
    expect(groups).toMatch(/columns:\s*15rem\s+3\s*;/)
    expect(groups).toMatch(/column-gap:\s*32px\s*;/)
    expect(groups).not.toMatch(/display:\s*grid/)
  })

  it('never splits a group between two columns, and keeps the gap below a group', () => {
    const group = rule('.app-start__group')
    expect(group).toMatch(/break-inside:\s*avoid\s*;/)
    expect(group).toMatch(/margin-bottom:\s*28px\s*;/)
  })

  it('wraps every group in the element the two rules apply to, in the order of the groups', () => {
    expect(view).toMatch(/<div className="app-start__groups">\s*\{groups\.map\(\(g\) => \(\s*<div key=\{g\.id\} className="app-start__group">/)
  })
})
