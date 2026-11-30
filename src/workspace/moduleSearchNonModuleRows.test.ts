// UI prototype N6 (28.11.2026): the module search finds what is looked for in the same place but is not a module: Display options
// ("translate", "ORF", "settings") and Open a construct ("open"). Each row opens the one existing way.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { filterBarItems } from './barItemSearch'
import type { BarItem } from './barItems'
import { MODULE_INFO } from './moduleCatalog'

const src = fs.readFileSync(path.join(__dirname, 'barItems.tsx'), 'utf8')
const keywordsOf = (id: string): string[] => {
  // the launcher call of this id: its keyword list is the first [...] that closes the call
  const at = src.indexOf(`'${id}',`)
  const end = at + src.slice(at).search(/\]\s*,?\s*\),/) + 1
  return JSON.parse(src.slice(src.lastIndexOf('[', end), end).replace(/'/g, '"'))
}
const row = (id: string, label: string): BarItem => ({ id, label, title: label, icon: '', needs: { target: '', gate: 'none' }, keywords: keywordsOf(id), render: () => null })

describe('module search beyond modules (N6)', () => {
  const items = [row('display-options', 'Display options'), row('open-construct', 'Open a construct'), row('find', 'Find in construct')]
  it.each([
    ['translate', 'Display options'],
    ['ORF', 'Display options'],
    ['settings', 'Display options'],
    ['open', 'Open a construct'],
    ['find', 'Find in construct'],
  ])('"%s" finds %s', (q, label) => {
    expect(filterBarItems(items, q)[0]?.item.label).toBe(label)
  })
  it('both rows are in the catalogue and ring the existing ways', () => {
    expect(MODULE_INFO['display-options']?.group).toBe('view')
    expect(MODULE_INFO['open-construct']?.group).toBe('find')
    expect(src).toContain('OPEN_DISPLAY_OPTIONS_EVENT')
    expect(src).toContain('(c) => c.openConstruct()')
    expect(fs.readFileSync(path.join(__dirname, 'DisplayOptions.tsx'), 'utf8')).toContain('OPEN_DISPLAY_OPTIONS_EVENT')
  })
})
