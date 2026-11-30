// UI prototype N8 (28.11.2026): a dimmed Tools row shows its reason in place of the sentence, readable and at full strength.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the reason replaces the sentence on a disabled row and is not dimmed with it', () => {
  const tsx = fs.readFileSync(path.join(__dirname, 'TopBar.tsx'), 'utf8')
  expect(tsx).toContain('{item.info && enabled && <span className="app-bar-library__what">')
  expect(tsx).toContain('{!enabled && <span className="app-bar-library__reason">')
  const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')
  expect(css).toMatch(/\.app-bar-library__action:disabled \{\s*opacity: 1;/)
  expect(css).toMatch(/\.app-bar-library__reason \{\s*font-size: 12px;/)
})
