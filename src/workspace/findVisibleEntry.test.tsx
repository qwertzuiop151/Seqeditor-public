// UI prototype F1 (28.11.2026): Find has a visible entry, in the window's tab row and as a row of the Tools menu.
//
// buildBarItems cannot be imported in the node test environment (it drags in OVE's CSS through the tool registry, see
// barItemSearch.test.ts), so the bar item is checked on its source; the catalogue entry and the tab-row button are checked
// on the real modules.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { MODULE_INFO } from './moduleCatalog'
import WindowTabRowActions from './WindowTabRowActions'

describe('Find has a visible entry (UI prototype F1)', () => {
  it('is a module of the group Find in the one catalogue', () => {
    expect(MODULE_INFO.find?.group).toBe('find')
    expect(MODULE_INFO.find?.what).toMatch(/Ctrl\+F/)
  })

  it('the Tools menu row rings the same bell as Ctrl+F and needs a construct', () => {
    const src = fs.readFileSync(path.join(__dirname, 'barItems.tsx'), 'utf8')
    const block = src.slice(src.indexOf("'find',"), src.indexOf("'find',") + 600)
    expect(block).toMatch(/gate:\s*'construct'/)
    expect(block).toMatch(/dispatchEvent\(new Event\(OPEN_FIND_EVENT\)\)/)
  })

  it('the tab row shows a Find button while the popup is closed, and nothing while it is open', () => {
    const closed = renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} />)
    expect(closed).toMatch(/<button[^>]*bp3-icon-search[^>]*>Find<\/button>/)
    expect(renderToStaticMarkup(<WindowTabRowActions findOpen onFind={() => {}} />)).toBe('')
  })
})
