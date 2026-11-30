// UI prototype D4 (28.11.2026): the enzyme list of the Enzymes dialog grows with the window instead of a fixed 320 px.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the list height follows the window, with 320 px as the floor', () => {
  const css = fs.readFileSync(path.join(__dirname, 'EnzymePanel.css'), 'utf8')
  const rule = css.slice(css.indexOf('.enzyme-panel__list {'), css.indexOf('}', css.indexOf('.enzyme-panel__list {')))
  expect(rule).toContain('max-height: max(320px, calc(88vh - 340px));')
})
