// UI prototype F9 (28.11.2026): the way into the help window is a button with the word "Help", not a bare question mark.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the help button carries the word Help', () => {
  const src = fs.readFileSync(path.join(__dirname, 'TopBar.tsx'), 'utf8')
  expect(src).toMatch(/bp3-icon-help"[\s\S]{0,200}onClick=\{\(\) => setHelpOpen\(true\)\}\s*>\s*Help\s*<\/button>/)
})
