// Designer review 29.11.2026, finding 8: the module search found the Designer by "design", "sketch" and "blocks" but not by the
// other words a first user tried. "construct map" and "plasmid map" are deliberately NOT keywords: they name the map views of an
// existing construct, and sending them to the Designer would mislead.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { filterBarItems } from './barItemSearch'

const src = fs.readFileSync(path.join(__dirname, 'barItems.tsx'), 'utf8')
const designerKeywords = (): string[] => {
  const m = /launcher\(\s*'design',[\s\S]*?\[([^\]]*)\],\s*\)/.exec(src)
  if (!m) throw new Error('Designer launcher not found in barItems.tsx')
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

it('the Designer is found by schematic, cassette and draw, not by the map words', () => {
  const kw = designerKeywords()
  for (const w of ['schematic', 'cassette', 'draw']) expect(kw).toContain(w)
  for (const w of ['construct map', 'plasmid map']) expect(kw).not.toContain(w)
  const items = [{ id: 'design', label: 'Designer', title: 'Sketch a construct as named blocks', keywords: kw }]
  for (const q of ['schematic', 'cassette', 'draw']) {
    expect(filterBarItems(items as never, q).map((h) => (h as { item: { id: string } }).item.id)).toEqual(['design'])
  }
})
