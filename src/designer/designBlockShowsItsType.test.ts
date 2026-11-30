// Designer review 29.11.2026, finding 6: the Type of a block had no visible effect until export. It is the block's second line.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('a block with a type shows it as a smaller second line under the name; a block without one has no such line', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  const view = src.slice(src.indexOf('function BoxView('), src.indexOf('function BoxNameInput('))
  expect(view).toMatch(/\{box\.type && \(\s*<span data-block-type[^>]*>\s*\{box\.type\}\s*<\/span>/)
  expect(view.indexOf('{box.name}')).toBeLessThan(view.indexOf('data-block-type'))
})
