// Designer review 29.11.2026, finding 11: the design title is an in-place field that looked like plain heading text. It shows the
// frame of every field on hover and its focus colour in focus.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the title field carries design-title-field, whose rules draw a frame on hover and focus', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).toContain('className="field-bare design-title-field"')
  const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')
  expect(css).toMatch(/\.design-title-field:hover \{\s*border-color: var\(--field-border\);/)
  expect(css).toMatch(/\.design-title-field:focus \{\s*border-color: var\(--field-border-focus\);/)
  // no inline border on the field, which would outrank the class
  const style = src.slice(src.indexOf('const titleInputStyle'), src.indexOf('const trackScrollStyle'))
  expect(style).not.toContain('border:')
})
