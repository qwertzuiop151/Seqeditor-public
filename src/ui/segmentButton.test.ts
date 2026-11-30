// UI prototype R61 (28.11.2026): the chosen option of a segmented row is shown by form (pressed, heavier label), never blue (#61, #54).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { segmentButtonClass } from './segmentButton'

it('chosen = pressed, never the primary intent', () => {
  expect(segmentButtonClass(true)).toBe('bp3-button bp3-small app-segment bp3-active')
  expect(segmentButtonClass(false)).toBe('bp3-button bp3-small app-segment')
  expect(segmentButtonClass(true)).not.toContain('intent')
})
it('the pressed segment has a heavier label in the stylesheet', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')
  expect(css).toMatch(/\.bp3-button\.app-segment\.bp3-active \{[^}]*font-weight: 650;/)
})
