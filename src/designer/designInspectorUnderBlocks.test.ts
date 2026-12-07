// UI prototype N7 (28.11.2026): the edit row of a selected block stands directly under the blocks, not at the bottom edge.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the track shrinks to its height while a block is selected, and the space below follows the edit row', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).toContain("style={selected ? { ...trackScrollStyle, flex: '0 1 auto' } : trackScrollStyle}")
  expect(src).toContain('{selected && <div style={{ flex: 1 }} onMouseDown={() => setSelectedId(null)} />}')
  expect(src.indexOf('<Inspector')).toBeLessThan(src.indexOf('{selected && <div style={{ flex: 1 }}'))
})

it('a press on the scrollbar of the strip of blocks does not deselect the block (07.12.2026: the strip grew and its scrollbar left the pointer)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).toContain("import { pressIsOnScrollbar } from '../ui/pressIsOnScrollbar'")
  expect(src.replace(/\r\n/g, '\n')).toContain('onMouseDown={(e) => {\n          if (!pressIsOnScrollbar(e, e.currentTarget)) setSelectedId(null)\n        }}')
})
